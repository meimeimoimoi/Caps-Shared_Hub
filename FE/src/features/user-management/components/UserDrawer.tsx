import { USER_ROLE_BADGE_CLASS } from '../constants'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { KeyRound, Lock, LockOpen, LoaderCircle } from 'lucide-react'
import { formatDate, formatDateTime } from '@/lib/utils'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { Modal } from '@/components/ui/feedback/modal'
import { FormField } from '@/components/ui/forms/form-field'
import { Pagination } from '@/components/ui/navigation/pagination'
import { usePagination } from '@/hooks/usePagination'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { USER_STATUS } from '../constants'
import { useOpenCases } from '../hooks/useUsers'
import type { ManagedUser } from '../types'

type Action = 'lock' | 'unlock' | 'reset'

// Same minimum as the auth API and other audited admin changes, so every reason explains itself
const MIN_REASON_LENGTH = 10

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-2 py-4">
      <dt className="text-fg-muted text-xs font-medium">{label}</dt>
      <dd className="text-fg-strong min-w-0 font-medium [overflow-wrap:anywhere]">
        {children}
      </dd>
    </div>
  )
}

// Confirm account actions inside the detail modal before submitting.
export function UserDrawer({
  user,
  isSelf,
  canLock,
  onClose,
  onLock,
  onCancelLock,
  onReset,
}: {
  user: ManagedUser
  /** Prevent the signed-in account from locking itself. */
  isSelf: boolean
  /** Only expert and staff accounts are locked, never a client's (Trí 2026-12-29) */
  canLock: boolean
  onClose: () => void
  onLock: (
    locked: boolean,
    reason: string,
    immediate: boolean
  ) => Promise<unknown>
  onCancelLock: () => Promise<unknown>
  onReset: (reason: string) => Promise<unknown>
}) {
  const { t } = useTranslation(['admin', 'common'])
  const [action, setAction] = useState<Action | null>(null)
  const [reason, setReason] = useState('')
  // Only an authority's request skips the 5-day notice (TMĐT law art. 17(2)(e) and (g))
  const [immediate, setImmediate] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const initials = user.name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase()
  const locked = user.status === 'LOCKED'
  // Locking someone in a running case leaves it hanging: say so before the admin confirms
  const { data: open } = useOpenCases(user.id, action === 'lock')
  const openTotal = open ? open.asClient + open.asExpert : 0
  const history = usePagination(user.history ?? [], user.id, 5)

  const run = () => {
    if (reason.trim().length < MIN_REASON_LENGTH)
      return setError(
        t('users.action.lockReasonMin', { count: MIN_REASON_LENGTH })
      )
    setBusy(true)
    setError(null)
    const done =
      action === 'reset'
        ? onReset(reason.trim())
        : onLock(action === 'lock', reason.trim(), immediate)
    done
      .then(() => {
        setAction(null)
        setReason('')
      })
      .catch(() => setError(t('common:states.actionFailed')))
      .finally(() => setBusy(false))
  }

  const start = (a: Action) => {
    setAction(a)
    setReason('')
    setImmediate(false)
    setError(null)
  }

  const cancelLock = () => {
    setBusy(true)
    setError(null)
    onCancelLock()
      .catch(() => setError(t('common:states.actionFailed')))
      .finally(() => setBusy(false))
  }

  if (action)
    return (
      <Modal
        title={
          action === 'reset'
            ? t('users.action.resetTitle')
            : t(
                action === 'lock'
                  ? 'users.action.lockTitle'
                  : 'users.action.unlockTitle',
                { name: user.name }
              )
        }
        titleAddon={
          <HelpTip label={t('users.col.actions')}>
            {t(
              action === 'lock'
                ? 'users.action.lockBody'
                : action === 'unlock'
                  ? 'users.action.unlockBody'
                  : 'users.action.resetBody',
              { email: user.email }
            )}
          </HelpTip>
        }
        onClose={() => setAction(null)}
        preventClose={busy}
        onSubmit={run}
        footer={
          <>
            <button
              type="button"
              onClick={() => setAction(null)}
              disabled={busy}
              className="btn btn-press btn-secondary"
            >
              {t('users.action.cancel')}
            </button>
            <button
              type="submit"
              disabled={busy}
              aria-busy={busy}
              className={`btn btn-press ${action === 'lock' ? 'btn-danger' : 'btn-primary'}`}
            >
              {busy ? (
                <LoaderCircle
                  size={16}
                  className="animate-spin"
                  aria-hidden="true"
                />
              ) : action === 'reset' ? (
                <KeyRound size={16} aria-hidden="true" />
              ) : action === 'lock' ? (
                <Lock size={16} aria-hidden="true" />
              ) : (
                <LockOpen size={16} aria-hidden="true" />
              )}
              {t(
                action === 'lock'
                  ? 'users.action.lockConfirm'
                  : action === 'unlock'
                    ? 'users.action.unlockConfirm'
                    : 'users.action.resetConfirm'
              )}
            </button>
          </>
        }
      >
        <div
          className={`mt-4 flex items-center gap-3 rounded-lg px-4 py-3 text-sm ${action === 'lock' ? 'bg-danger-soft text-danger' : 'bg-sunken text-fg-strong'}`}
        >
          {action === 'reset' ? (
            <KeyRound size={18} aria-hidden="true" />
          ) : (
            <Lock size={18} aria-hidden="true" />
          )}
          <span className="min-w-0 font-medium break-words">{user.email}</span>
        </div>
        {action === 'lock' && open && openTotal > 0 && (
          <p
            role="alert"
            className="bg-warning-soft text-warning mt-4 rounded-lg px-4 py-3 text-sm"
          >
            {t('users.action.lockOpenCases', {
              count: openTotal,
              asClient: open.asClient,
              asExpert: open.asExpert,
            })}
            {open.asExpert > 0 && ` ${t('users.action.lockOpenCasesExpert')}`}
          </p>
        )}
        {action === 'lock' && (
          <label className="bg-sunken mt-4 flex items-center gap-2.5 rounded-lg px-3 py-3 text-sm">
            <input
              type="checkbox"
              disabled={busy}
              className="accent-accent size-4"
              checked={immediate}
              onChange={(e) => setImmediate(e.target.checked)}
            />
            {t('users.action.lockImmediate')}
          </label>
        )}
        <FormField
          htmlFor="user-action-reason"
          label={t(`users.action.${action}Reason`)}
          help={t(`users.action.${action}ReasonHint`)}
          className="mt-5 !mb-0"
        >
          <textarea
            id="user-action-reason"
            rows={4}
            maxLength={500}
            value={reason}
            disabled={busy}
            onChange={(event) => setReason(event.target.value)}
            aria-invalid={!!error}
            aria-describedby={error ? 'user-action-error' : undefined}
            className="border-border-control focus:border-fg-muted bg-paper min-h-28 resize-none rounded-lg border px-3 py-3 text-sm outline-none"
          />
        </FormField>
        <span className="text-fg-muted num mt-2 block text-right text-xs">
          {reason.length}/500
        </span>
        {error && (
          <p
            id="user-action-error"
            role="alert"
            className="bg-danger-soft text-danger mt-3 rounded-lg px-3 py-2 text-sm"
          >
            {error}
          </p>
        )}
      </Modal>
    )

  return (
    <Modal
      size="md"
      preventClose={busy}
      title={
        <span className="flex min-w-0 items-center gap-4">
          <span
            aria-hidden="true"
            className="bg-accent-soft text-accent-text font-num flex size-11 shrink-0 items-center justify-center rounded-full text-base font-semibold"
          >
            {initials || 'U'}
          </span>
          <span className="min-w-0 [overflow-wrap:anywhere]">{user.name}</span>
        </span>
      }
      onClose={onClose}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-3">
          {locked ? (
            <button
              type="button"
              onClick={() => start('unlock')}
              className="btn btn-press btn-secondary"
            >
              <LockOpen size={16} aria-hidden="true" />
              {t('users.action.unlock')}
            </button>
          ) : user.lockScheduledAt ? (
            <button
              type="button"
              onClick={cancelLock}
              disabled={busy}
              aria-busy={busy}
              className="btn btn-press btn-secondary"
            >
              <LockOpen size={16} aria-hidden="true" />
              {t('users.action.cancelLock')}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => start('lock')}
              disabled={isSelf || !canLock}
              title={
                isSelf
                  ? t('users.drawer.self')
                  : canLock
                    ? undefined
                    : t('users.drawer.clientNoLock')
              }
              className="btn btn-press bg-danger-soft text-danger hover:bg-danger-soft/80 border-transparent"
            >
              <Lock size={16} aria-hidden="true" />
              {t('users.action.lock')}
            </button>
          )}
          <button
            type="button"
            onClick={() => start('reset')}
            disabled={locked}
            className="btn btn-press btn-secondary order-first"
          >
            <KeyRound size={16} aria-hidden="true" />
            {t('users.action.reset')}
          </button>
        </div>
      }
    >
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <StatusBadge
          showIndicator={false}
          status={{
            ...USER_STATUS[user.status],
            label: t(USER_STATUS[user.status].label),
          }}
        />
        <ul
          aria-label={t('users.drawer.role')}
          className="flex flex-wrap gap-2"
        >
          {(user.roles?.length ? user.roles : [user.role]).map((role) => (
            <li
              key={role}
              className={`rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${USER_ROLE_BADGE_CLASS[role]}`}
            >
              {t(`users.role.${role}`)}
            </li>
          ))}
        </ul>
      </div>

      <div className="border-border-subtle mt-5 rounded-lg border px-4">
        <dl className="border-border-subtle grid gap-x-6 border-b text-sm sm:grid-cols-2">
          <Row label={t('users.drawer.email')}>{user.email}</Row>
          <Row label={t('users.drawer.phone')}>
            {user.phone?.trim() || t('users.drawer.notUpdated')}
          </Row>
        </dl>
        <dl className="grid gap-x-6 text-sm sm:grid-cols-2">
          <Row label={t('users.drawer.created')}>
            <time dateTime={user.createdAt} className="num">
              {formatDate(user.createdAt)}
            </time>
          </Row>
          <Row label={t('users.drawer.lastLogin')}>
            {user.lastLoginAt ? (
              <time dateTime={user.lastLoginAt} className="num">
                {formatDateTime(user.lastLoginAt)}
              </time>
            ) : (
              t('users.never')
            )}
          </Row>
        </dl>
      </div>
      {user.lockReason && (
        <dl className="bg-danger-soft mt-4 rounded-xl px-5 text-sm">
          {user.lockScheduledAt && (
            <Row label={t('users.drawer.lockScheduledAt')}>
              <time dateTime={user.lockScheduledAt} className="num">
                {formatDateTime(user.lockScheduledAt)}
              </time>
            </Row>
          )}
          <Row label={t('users.drawer.lockReason')}>{user.lockReason}</Row>
          {user.appeal && (
            <Row label={t('users.drawer.appeal')}>
              <span className="whitespace-pre-wrap">{user.appeal}</span>
            </Row>
          )}
        </dl>
      )}
      {error && (
        <p
          role="alert"
          className="bg-danger-soft text-danger mt-3 rounded-lg px-3 py-2 text-sm"
        >
          {error}
        </p>
      )}
      {isSelf && (
        <p className="text-fg-muted mt-3 text-sm">{t('users.drawer.self')}</p>
      )}
      {(user.roles ?? [user.role]).includes('EXPERT') && (
        <Link
          to="/admin/experts"
          className="text-accent-text mt-3 inline-block text-sm underline underline-offset-4"
        >
          {t('users.drawer.expertLink')}
        </Link>
      )}

      {!!user.history?.length && (
        <>
          <h3 className="text-fg-strong mt-6 text-sm font-semibold">
            {t('users.drawer.history')}
          </h3>
          <ol className="mt-2 space-y-2 text-sm">
            {history.rows.map((h) => (
              <li
                key={h.at + h.text}
                className="grid gap-1 [overflow-wrap:anywhere] sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-4"
              >
                <span className="text-fg-muted num">
                  {formatDateTime(h.at)}
                </span>
                <span>
                  <span className="text-fg-strong">{h.actor}</span> · {h.text}
                </span>
              </li>
            ))}
          </ol>
          {history.pageCount > 1 && (
            <Pagination
              page={history.page}
              pageSize={history.pageSize}
              total={history.total}
              onPageChange={history.setPage}
              onPageSizeChange={history.setPageSize}
            />
          )}
        </>
      )}
    </Modal>
  )
}
