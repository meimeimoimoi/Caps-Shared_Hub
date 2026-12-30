import {
  ListSearchInput,
  ListToolbar,
} from '@/components/ui/forms/list-toolbar'
import {
  ChevronDown,
  Download,
  FilterX,
  RefreshCw,
  LoaderCircle,
} from 'lucide-react'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { foldVietnamese, formatDateTime } from '@/lib/utils'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { useId, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AdminLayout } from '@/app/layouts/admin/AdminLayout'
import { useAdminNav } from '@/app/layouts/admin/useAdminNav'
import { PageHeader } from '@/components/ui/layout/page-header'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { LoadError } from '@/components/ui/feedback/load-error'
import { Toast } from '@/components/ui/feedback/toast'
import { useFormatters } from '@/hooks/useFormatters'
import { useAccount } from '@/features/auth'
import {
  downloadExpertContractData,
  getUsers,
  keepLock,
  setUserLocked,
} from '@/features/user-management/api/usersApi'
import { usersKeys } from '@/features/user-management/api/queryKeys'
import type { ManagedUser } from '@/features/user-management/types'

const MIN_MESSAGE = 10
const MAX_MESSAGE = 500
const FILTERS = ['all', 'waiting', 'silent', 'answered'] as const
type Filter = (typeof FILTERS)[number]
type Stage = Exclude<Filter, 'all'>

// An explanation waits until an admin unlocks or keeps the lock with an answer
const stageOf = (u: ManagedUser): Stage =>
  !u.appeal ? 'silent' : u.appealAnsweredAt ? 'answered' : 'waiting'
const ORDER: Record<Stage, number> = { waiting: 0, silent: 1, answered: 2 }
const TONE = {
  waiting: 'warning',
  silent: 'info',
  answered: 'neutral',
} as const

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
  const all = (users.data ?? []).filter((u) => u.status === 'LOCKED')
  const count = (value: Filter) =>
    value === 'all'
      ? all.length
      : all.filter((u) => stageOf(u) === value).length
  const locked = all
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
            className="btn btn-secondary btn-press"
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
      <ListToolbar className="mt-6">
        <div
          role="group"
          aria-label={t('locked.filter')}
          className="flex flex-wrap gap-2"
        >
          {FILTERS.map((value) => {
            const active = filter === value
            return (
              <button
                type="button"
                key={value}
                aria-pressed={active}
                onClick={() => setFilter(value)}
                className={`rounded-control focus-visible:outline-accent inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold transition-colors ${active ? 'bg-accent text-on-accent' : 'text-fg hover:bg-sunken'}`}
              >
                {t(`locked.filters.${value}`)}
                <span className="num opacity-80">{count(value)}</span>
              </button>
            )
          })}
        </div>
        <ListSearchInput
          label={t('listUi.searchUser')}
          className="min-w-56 flex-1"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={t('listUi.searchUser')}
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
      </ListToolbar>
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
          <EmptyState appearance="accent"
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
        <ul
          className="paper divide-border-subtle mt-6 divide-y overflow-hidden"
          aria-label={t('locked.title')}
        >
          {locked.map((u, i) => (
            // A new stage (the user explained while the page was open) starts the decision again
            <LockedItem
              key={`${u.id}-${stageOf(u)}`}
              user={u}
              defaultOpen={i === 0 && stageOf(u) === 'waiting'}
              onDone={setToast}
            />
          ))}
        </ul>
      )}
      {toast && <Toast message={toast} onDone={() => setToast(null)} />}
    </AdminLayout>
  )
}

/** One locked account: a short row that opens to both sides of the story and the decision. */
function LockedItem({
  user: u,
  defaultOpen,
  onDone,
}: {
  user: ManagedUser
  defaultOpen: boolean
  onDone: (message: string) => void
}) {
  const { t } = useTranslation('admin')
  const f = useFormatters()
  const me = useAccount('admin')
  const client = useQueryClient()
  const id = useId()
  const stage = stageOf(u)
  const [open, setOpen] = useState(defaultOpen)
  // Only a waiting explanation can be answered with a kept lock; otherwise the one decision is to unlock.
  // Nothing is preselected, so unlocking is never the default.
  const [choice, setChoice] = useState<'keep' | 'unlock' | null>(
    stage === 'waiting' ? null : 'unlock'
  )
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
  // A locked expert cannot sign in to download their contracts, so the admin sends the file (Decree 248)
  const contracts = useMutation({
    mutationFn: () => downloadExpertContractData(u.id, u.email),
  })
  const tooShort = message.trim().length < MIN_MESSAGE
  const problem = !tried
    ? null
    : !choice
      ? t('locked.chooseDecision')
      : tooShort
        ? t('users.action.lockReasonMin', { count: MIN_MESSAGE })
        : null
  const submit = (e: FormEvent) => {
    e.preventDefault()
    setTried(true)
    if (choice && !tooShort && !decide.isPending)
      decide.mutate(choice === 'keep')
  }
  // How long the account has sat in its current stage
  const since =
    stage === 'waiting'
      ? u.appealedAt
      : stage === 'silent'
        ? u.lockedAt
        : u.appealAnsweredAt
  // Read the clock once when the row mounts: an age a few minutes old is fine for a waiting time
  const [now] = useState(Date.now)
  const ago = (iso: string) => {
    const minutes = (now - Date.parse(iso)) / 60_000
    return minutes < 60
      ? f.relativeTime(-Math.round(minutes), 'minute')
      : minutes < 1440
        ? f.relativeTime(-Math.round(minutes / 60), 'hour')
        : f.relativeTime(-Math.floor(minutes / 1440), 'day')
  }
  const label = {
    waiting: t('locked.appealed'),
    answered: t('locked.answered'),
    silent: t('locked.noAppeal'),
  }[stage]

  return (
    <li className="min-w-0 [overflow-wrap:anywhere]">
      <h2 className="font-sans">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`${id}-panel`}
          onClick={() => setOpen(!open)}
          className="hover:bg-sunken focus-visible:outline-accent grid w-full cursor-pointer gap-x-6 gap-y-2 px-5 py-4 text-left text-sm transition-colors md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)_auto_auto] md:items-center md:px-6"
        >
          <span className="min-w-0">
            <span className="text-fg-strong block truncate text-base font-semibold">
              {u.name}
            </span>
            <span className="text-fg-muted block truncate">{u.email}</span>
          </span>
          <span className="text-fg truncate">{u.lockReason ?? '—'}</span>
          <span className="flex flex-wrap items-center gap-2 whitespace-nowrap">
            <StatusBadge
              showIndicator={false}
              status={{ label, tone: TONE[stage] }}
            />
            {since && <span className="text-fg-muted">{ago(since)}</span>}
          </span>
          <ChevronDown
            size={18}
            aria-hidden="true"
            className={`text-fg-muted hidden transition-transform md:block ${open ? 'rotate-180' : ''}`}
          />
        </button>
      </h2>
      {open && (
        <div id={`${id}-panel`} className="space-y-4 px-5 pb-6 md:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm">
              <span className="text-fg-muted">{t('users.role.label')}: </span>
              {(u.roles ?? [u.role]).map((r) => t(`users.role.${r}`)).join(', ')}
            </p>
            <span className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => contracts.mutate()}
                disabled={contracts.isPending}
                aria-busy={contracts.isPending}
                className="btn btn-press btn-secondary"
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
          </div>
          {contracts.isError && (
            <p role="alert" className="text-danger text-sm">
              {t('locked.contractDataFailed')}
            </p>
          )}
          {/* The charge and the answer side by side, so they can be weighed against each other */}
          <div className="grid gap-3 md:grid-cols-2">
            <Statement
              title={t('users.drawer.lockReason')}
              text={u.lockReason}
              at={u.lockedAt}
            />
            <Statement
              title={t('users.drawer.appeal')}
              text={u.appeal}
              at={u.appealedAt}
              empty={t('locked.noAppeal')}
            />
          </div>
          {u.appealAnsweredAt && (
            <Statement
              title={t('locked.answer')}
              text={u.appealReply}
              at={u.appealAnsweredAt}
            />
          )}
          <form
            noValidate
            onSubmit={submit}
            className="border-border space-y-3 border-t pt-4"
          >
            {stage === 'waiting' && (
              <fieldset>
                <legend className="text-fg-strong font-semibold">
                  {t('locked.decision')}
                </legend>
                <div className="mt-2 flex flex-wrap gap-2">
                  {(['keep', 'unlock'] as const).map((c) => (
                    <label
                      key={c}
                      className={`rounded-control inline-flex cursor-pointer items-center gap-2 border px-4 py-2.5 text-sm font-semibold transition-colors ${choice === c ? 'border-accent bg-accent-soft text-accent-text' : 'border-border-control hover:bg-sunken'}`}
                    >
                      <input
                        type="radio"
                        name={`${id}-decision`}
                        checked={choice === c}
                        onChange={() => setChoice(c)}
                        disabled={decide.isPending}
                        className="accent-accent"
                      />
                      {t(c === 'keep' ? 'locked.keepLock' : 'locked.unlock')}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <div className="flex items-baseline justify-between gap-4">
              <label
                htmlFor={`${id}-message`}
                className="text-fg-strong font-semibold"
              >
                {t('locked.message')}
              </label>
              <span className="num text-fg-muted text-sm" aria-hidden="true">
                {message.length}/{MAX_MESSAGE}
              </span>
            </div>
            <textarea
              id={`${id}-message`}
              rows={3}
              maxLength={MAX_MESSAGE}
              value={message}
              placeholder={t('locked.minChars', { count: MIN_MESSAGE })}
              aria-invalid={tried && tooShort}
              aria-describedby={
                problem || decide.error ? `${id}-error` : undefined
              }
              onChange={(e) => setMessage(e.target.value)}
              disabled={decide.isPending}
              className="border-border-control focus:border-fg-muted bg-paper min-h-24 w-full resize-none rounded-lg border px-3 py-3 text-sm outline-none"
            />
            {(problem || decide.error) && (
              <p
                id={`${id}-error`}
                role="alert"
                className="text-danger text-sm"
              >
                {problem ?? t('listUi.actionFailed')}
              </p>
            )}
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
              {choice === 'keep'
                ? t('locked.keepLock')
                : choice === 'unlock'
                  ? t('locked.unlock')
                  : t('locked.confirm')}
            </button>
          </form>
        </div>
      )}
    </li>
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
    <section className="bg-sunken rounded-lg p-4 text-sm">
      <h3 className="text-fg-muted font-semibold">{title}</h3>
      <p
        className={`mt-2 whitespace-pre-wrap ${text ? 'text-fg-strong' : 'text-fg-muted'}`}
      >
        {text ?? empty}
      </p>
      {at && <p className="num text-fg-muted mt-2">{formatDateTime(at)}</p>}
    </section>
  )
}
