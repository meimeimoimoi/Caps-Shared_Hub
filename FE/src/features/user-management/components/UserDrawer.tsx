import { Toast } from '@/components/ui/feedback/toast'
import { USER_ROLE_BADGE_CLASS } from '../constants'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { CalendarDays, Clock3, KeyRound, Lock, LockOpen, LoaderCircle, Mail, Phone, ShieldCheck, type LucideIcon } from 'lucide-react'
import { formatDate, formatDateTime } from '@/lib/utils'
import { Modal } from '@/components/ui/feedback/modal'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { FormField } from '@/components/ui/forms/form-field'
import { Pagination } from '@/components/ui/navigation/pagination'
import { usePagination } from '@/hooks/usePagination'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { USER_STATUS, displayStatus } from '../constants'
import { useOpenCases } from '../hooks/useUsers'
import type { ManagedUser } from '../types'

type Action = 'lock' | 'unlock' | 'reset'

// Same minimum as the auth API and other audited admin changes, so every reason explains itself
const MIN_REASON_LENGTH = 10

function Row({ label, icon: Icon, children }: { label: string; icon?: LucideIcon; children: ReactNode }) {
  if (Icon)
    return (
      <div className="grid min-w-0 gap-1.5 py-3 sm:grid-cols-[10rem_minmax(0,1fr)] sm:items-baseline sm:gap-4">
        <dt className="text-fg-muted flex items-center gap-2">
          <Icon size={16} aria-hidden="true" className="shrink-0" />
          {label}
        </dt>
        <dd className="text-fg-strong min-w-0 pl-6 font-medium [overflow-wrap:anywhere] sm:pl-0">
          {children}
        </dd>
      </div>
    )
  return (
    <div className="grid min-w-0 gap-1.5 py-3 first:pt-0 last:pb-0">
      <dt className="text-fg-strong font-semibold">{label}</dt>
      <dd className="min-w-0 leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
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
  const [actionError, setActionError] = useState<string | null>(null)
  const initials = user.name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase()
  const status = displayStatus(user)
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
      .catch(() => setActionError(t('common:states.actionFailed')))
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
      .catch(() => setActionError(t('common:states.actionFailed')))
      .finally(() => setBusy(false))
  }

  if (action) {
    const title = t(action === 'reset' ? 'users.action.resetTitle' : `users.action.${action}Confirm`)
    return (
      <Modal
        title={title}
        titleAddon={
          <HelpTip label={title}>
            {t(`users.action.${action}Body`, { email: user.email })}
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
              className="btn btn-press btn-secondary action-hover"
            >
              {t('users.action.cancel')}
            </button>
            <button
              type="submit"
              disabled={busy || reason.trim().length < MIN_REASON_LENGTH}
              aria-busy={busy}
              className={`btn btn-press ${action === 'lock' && immediate ? 'btn-danger' : 'btn-primary'}`}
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
                  ? immediate
                    ? 'users.action.lockNow'
                    : 'users.action.scheduleLock'
                  : action === 'unlock'
                    ? 'users.action.unlockConfirm'
                    : 'users.action.resetConfirm'
              )}
            </button>
          </>
        }
      >
        <div className="bg-sunken mt-5 flex items-center gap-3 rounded-xl p-4">
          <span aria-hidden="true" className="bg-accent-soft text-accent-text grid size-11 shrink-0 place-items-center rounded-full font-semibold">
            {initials || 'U'}
          </span>
          <div className="min-w-0 text-sm [overflow-wrap:anywhere]">
            <p className="text-fg-strong font-semibold">{user.name}</p>
            <p className="text-fg-muted mt-1">{user.email}</p>
          </div>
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
          <fieldset className="mt-4 grid min-w-0 gap-2" disabled={busy}>
            <legend className="mb-2 text-sm font-semibold">{t('users.action.lockMode')}</legend>
            {[false, true].map((now) => (
              <label
                key={String(now)}
                className={`border-border-subtle hover:bg-sunken flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 text-sm transition-colors has-focus-visible:ring-2 has-focus-visible:ring-offset-2 has-disabled:cursor-not-allowed ${now
                  ? 'has-checked:border-danger has-checked:bg-danger-soft has-focus-visible:ring-danger'
                  : 'has-checked:border-accent has-checked:bg-accent-soft has-focus-visible:ring-accent'}`}
              >
                <input
                  type="radio"
                  name="lockMode"
                  value={now ? 'immediate' : 'scheduled'}
                  className={now ? 'size-4 shrink-0 accent-danger' : 'size-4 shrink-0 accent-accent'}
                  checked={immediate === now}
                  onChange={() => setImmediate(now)}
                />
                <span className="grid gap-1">
                  <strong className="font-semibold">{t(now ? 'users.action.lockNow' : 'users.action.lockLater')}</strong>
                  <span>{t(now ? 'users.action.immediateNotice' : 'users.action.scheduleNotice')}</span>
                </span>
              </label>
            ))}
          </fieldset>
        )}
        <FormField
          required
          htmlFor="user-action-reason"
          label={t(`users.action.${action}Reason`)}
          help={t(`users.action.${action}ReasonHint`)}
          className="mt-5 !mb-0"
        >
          <textarea
            id="user-action-reason"
            required
            placeholder={t('users.action.reasonPlaceholder')}
            rows={4}
            maxLength={500}
            value={reason}
            disabled={busy}
            onChange={(event) => {
              setReason(event.target.value)
              setError(null)
            }}
            aria-invalid={!!error}
            aria-describedby={error ? 'user-action-error' : 'user-action-hint'}
            className="border-border bg-paper focus:border-accent focus:ring-accent/15 min-h-28 w-full resize-y rounded-xl border p-3 text-sm outline-none! transition-colors focus:ring-2"
          />
        </FormField>
        <div id="user-action-hint" className="text-fg-muted mt-2 flex justify-between gap-3 text-xs">
          <span>{t('users.action.reasonMinimum', { count: MIN_REASON_LENGTH })}</span>
          <span className="tabular-nums">{reason.length}/500</span>
        </div>
        {actionError && <Toast message={{ tone: 'error', text: actionError }} onDone={() => setActionError(null)} />}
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
  }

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
          <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <span className="min-w-0 [overflow-wrap:anywhere]">{user.name}</span>
            <StatusBadge
              className="text-xs font-medium tracking-normal"
              status={{
                ...USER_STATUS[status],
                label: t(USER_STATUS[status].label),
              }}
            />
          </span>
        </span>
      }
      onClose={onClose}
      footer={
        <div className="flex w-full flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-end [&>button]:h-auto [&>button]:min-h-10 [&>button]:py-2 [&>button]:text-sm [&>button]:whitespace-normal [&_svg]:shrink-0">
          {locked ? (
            <button type="button" onClick={onClose} className="btn btn-secondary">
              {t('common:actions.close')}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => start('reset')}
              className="btn btn-press btn-secondary action-hover"
            >
              <KeyRound size={16} aria-hidden="true" />
              {t('users.action.reset')}
            </button>
          )}
          {locked ? (
            <button
              type="button"
              onClick={() => start('unlock')}
              className="btn btn-press btn-primary"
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
              className="btn btn-press bg-danger-soft text-danger enabled:hover:bg-danger enabled:hover:text-white border-transparent"
            >
              <Lock size={16} aria-hidden="true" />
              {t('users.action.lock')}
            </button>
          )}
        </div>
      }
    >
      <dl className="border-border-subtle divide-border-subtle mt-5 divide-y border-t text-sm">
        <Row icon={Mail} label={t('users.drawer.email')}>{user.email}</Row>
        <Row icon={Phone} label={t('users.drawer.phone')}>
          {user.phone?.trim() || (
            <span className="text-fg-muted font-normal">{t('users.drawer.notUpdated')}</span>
          )}
        </Row>
        <Row icon={ShieldCheck} label={t('users.drawer.role')}>
          <ul
            aria-label={t('users.drawer.role')}
            className="flex flex-wrap gap-2"
          >
            {(user.roles?.length ? user.roles : [user.role]).map((role) => (
              <li
                key={role}
                className={`rounded-md border px-2 py-1 text-xs font-medium ${USER_ROLE_BADGE_CLASS[role]}`}
              >
                {t(`users.role.${role}`)}
              </li>
            ))}
          </ul>
        </Row>
        <Row icon={CalendarDays} label={t('users.drawer.created')}>
          <time dateTime={user.createdAt} className="tabular-nums">
            {formatDate(user.createdAt)}
          </time>
        </Row>
        <Row icon={Clock3} label={t('users.drawer.lastLogin')}>
          {user.lastLoginAt ? (
            <time dateTime={user.lastLoginAt} className="tabular-nums">
              {formatDateTime(user.lastLoginAt)}
            </time>
          ) : (
            t('users.never')
          )}
        </Row>
      </dl>
      {(locked || user.lockScheduledAt) && (user.lockScheduledAt || user.lockReason || user.appeal) && (
        <div className="bg-sunken border-border-subtle mt-3 flex items-start gap-3 rounded-xl border p-4 text-sm">
          <span className="bg-danger-soft text-danger grid size-8 shrink-0 place-items-center rounded-full">
            <Lock size={16} aria-hidden="true" />
          </span>
          <dl className="divide-border-subtle min-w-0 flex-1 divide-y">
            {user.lockScheduledAt && (
              <Row label={t('users.drawer.lockScheduledAt')}>
                <time dateTime={user.lockScheduledAt} className="tabular-nums">
                  {formatDateTime(user.lockScheduledAt)}
                </time>
              </Row>
            )}
            {user.lockReason && (
              <Row label={t('users.drawer.lockReason')}>{user.lockReason}</Row>
            )}
            {user.appeal && (
              <Row label={t('users.drawer.appeal')}>{user.appeal}</Row>
            )}
          </dl>
        </div>
      )}
      {actionError && <Toast message={{ tone: 'error', text: actionError }} onDone={() => setActionError(null)} />}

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
