import { Toast } from '@/components/ui/feedback/toast'
import { RequiredMark } from '@/components/ui/forms/required-mark'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Check,
  Circle,
  CircleCheck,
  Eye,
  EyeOff,
  LoaderCircle,
  KeyRound,
  Monitor,
  LogOut,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { Modal } from '@/components/ui/feedback/modal'
import { authApi } from '../api/authApi'
import { useAuthStore } from '../store/authStore'
import { passwordRequirements } from '../utils/accountValidation'

const inputCls =
  'border-border-control bg-paper text-fg-strong h-10 w-full rounded-lg border px-3 text-sm font-normal focus-visible:border-accent focus-visible:outline-none!'

function Field({
  label,
  error,
  children,
  required = false,
}: {
  label: string
  required?: boolean
  error?: string
  children: ReactNode
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5 text-sm font-semibold">
      <span>{label}{required && <RequiredMark />}</span>
      {children}
      {error && (
        <span role="alert" className="text-danger text-caption font-normal">
          {error}
        </span>
      )}
    </label>
  )
}

/** A password input with its own eye button to show or hide what was typed */
function PasswordInput({
  value,
  onChange,
  autoComplete,
  describedBy,
  disabled = false,
  invalid = false,
}: {
  value: string
  onChange: (value: string) => void
  autoComplete: string
  describedBy?: string
  disabled?: boolean
  invalid?: boolean
}) {
  const { t } = useTranslation('auth')
  const [shown, setShown] = useState(false)
  return (
    <span className="relative block">
      <input
        type={shown ? 'text' : 'password'}
        autoComplete={autoComplete}
        required
        disabled={disabled}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn(inputCls, 'pr-10')}
      />
      <button
        type="button"
        onClick={() => setShown((v) => !v)}
        aria-label={
          shown
            ? t('changePassword.hidePassword')
            : t('changePassword.showPassword')
        }
        aria-pressed={shown}
        className="text-fg-muted hover:text-fg-strong focus-visible:text-accent-text absolute inset-y-0 right-0 grid w-10 place-items-center rounded-r-lg focus-visible:outline-2 focus-visible:outline-accent"
      >
        {shown ? (
          <EyeOff size={16} aria-hidden="true" />
        ) : (
          <Eye size={16} aria-hidden="true" />
        )}
      </button>
    </span>
  )
}

/* Reuse registration rules and explain missing requirements before confirmation. */
export function ChangePasswordForm({ client = false }: { client?: boolean }) {
  const { t } = useTranslation('auth')
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  /** Show validation feedback after a submit attempt. */
  const [tried, setTried] = useState(false)
  const [confirming, setConfirming] = useState(false)

  const rules = passwordRequirements(next)
  const mismatch = confirm.length > 0 && confirm !== next
  const sameAsCurrent = next.length > 0 && next === current
  const missing = [
    !current && t('changePassword.currentRequired'),
    ...rules.filter((r) => !r.met).map((r) => t(r.key)),
    confirm !== next && t('changePassword.mismatch'),
    sameAsCurrent && t('changePassword.sameAsCurrent'),
  ].filter((m): m is string => !!m)
  // Per input, in DOM order: current, new, repeat
  const invalid = [
    !current,
    rules.some((r) => !r.met) || sameAsCurrent,
    confirm !== next,
  ]

  const submit = () => {
    if (busy) return
    if (!client) setConfirming(false)
    setBusy(true)
    setError(null)
    authApi
      .changePassword({ currentPassword: current, newPassword: next })
      .then((session) => {
        // Replace the revoked session with the newly issued session.
        if (session)
          useAuthStore.getState().renewSession(session.user, session.token)
        setConfirming(false)
        setCurrent('')
        setNext('')
        setConfirm('')
        setTried(false)
        setDone(true)
      })
      .catch((err: Error) => setError(err.message))
      .finally(() => setBusy(false))
  }

  return (
    <>
      <form
        // Current password alone, then new and repeat side by side, so the card stays short
        className="mt-4 grid gap-4 sm:grid-cols-2"
        noValidate
        aria-busy={busy}
        onSubmit={(e) => {
          e.preventDefault()
          if (busy) return
          setDone(false)
          if (missing.length) {
            setTried(true)
            // Move focus to the first field that needs fixing
            e.currentTarget
              .querySelectorAll('input')
              [invalid.indexOf(true)]?.focus()
          } else setConfirming(true)
        }}
      >
        <div className="sm:col-span-2 sm:max-w-[calc(50%-0.5rem)]">
          <Field required={client} label={t('changePassword.current')}>
            <PasswordInput
              disabled={busy && client}
              autoComplete="current-password"
              invalid={tried && invalid[0]}
              value={current}
              onChange={setCurrent}
            />
          </Field>
        </div>
        <Field
          required={client}
          label={t('changePassword.new')}
          error={sameAsCurrent ? t('changePassword.sameAsCurrent') : undefined}
        >
          <PasswordInput
            disabled={busy && client}
            autoComplete="new-password"
            describedBy="new-password-rules"
            invalid={tried && invalid[1]}
            value={next}
            onChange={setNext}
          />
        </Field>
        <Field
          required={client}
          label={t('changePassword.confirm')}
          error={mismatch ? t('changePassword.mismatch') : undefined}
        >
          <PasswordInput
            disabled={busy && client}
            autoComplete="new-password"
            invalid={tried && invalid[2]}
            value={confirm}
            onChange={setConfirm}
          />
        </Field>
        <ul
          id="new-password-rules"
          aria-label={t('changePassword.rulesLabel')}
          // Small pills that turn green as each rule is met
          className="flex flex-wrap gap-1.5 sm:col-span-2"
        >
          {rules.map((r) => (
            <li
              key={r.key}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-colors',
                r.met
                  ? 'bg-success-soft text-success'
                  : tried
                    ? 'bg-danger-soft text-danger'
                    : 'bg-sunken text-fg-muted'
              )}
            >
              {r.met ? (
                <CircleCheck size={13} aria-hidden="true" />
              ) : (
                <Circle size={13} aria-hidden="true" />
              )}
              {/* Short label on the pill so all five fit one row; the full rule is read out and shown on hover */}
              <span
                aria-hidden="true"
                title={t(r.key)}
                className="whitespace-nowrap"
              >
                {t(
                  `passwordRulesShort.${r.key.slice('passwordRules.'.length) as 'length' | 'uppercase' | 'lowercase' | 'number' | 'symbol'}`
                )}
              </span>
              <span className="sr-only">{t(r.key)}</span>
              <span className="sr-only">
                , {r.met ? t('changePassword.met') : t('changePassword.notMet')}
              </span>
            </li>
          ))}
        </ul>

        {tried && missing.length > 0 && (
          <div role="alert" className="text-danger text-sm sm:col-span-2">
            <p className="font-semibold">{t('changePassword.missingTitle')}</p>
            <ul className="mt-1 list-disc pl-5">
              {missing.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </div>
        )}
        {error && !confirming && <Toast message={{ tone: 'error', text: error }} onDone={() => setError(null)} />}
        {done && (
          <p
            role="status"
            className="text-success flex items-center gap-2 text-sm sm:col-span-2"
          >
            <Check size={16} aria-hidden="true" />
            {t('changePassword.success')}
          </p>
        )}
        {/* The action on the right, like the profile card */}
        <div className={cn("flex justify-end sm:col-span-2", client && "border-border-subtle mt-2 border-t pt-4")}>
          <button
            type="submit"
            disabled={busy}
            aria-busy={busy}
            className={cn("btn btn-press btn-primary !h-10 min-w-40 !px-4 !text-sm", client && "min-w-44 max-sm:w-full")}
          >
            {busy ? (
              <LoaderCircle
                size={16}
                className="animate-spin"
                aria-hidden="true"
              />
            ) : (
              <KeyRound size={16} aria-hidden="true" />
            )}
            {busy && !client ? t('changePassword.submitting') : t('changePassword.submit')}
          </button>
        </div>
      </form>

      {/* Confirm before changing the password. */}
      {confirming && (
        <Modal
          title={t('changePassword.confirmTitle')}
          bodyClassName={client ? '[&_h2]:font-sans [&_h2]:text-xl' : undefined}
          description={client ? undefined : t('changePassword.confirmBody')}
          preventClose={busy}
          titleAddon={client ? <HelpTip label={t('changePassword.confirmTitle')}>{t('changePassword.sessionHelp')}</HelpTip> : undefined}
          onClose={() => setConfirming(false)}
          footer={
            <>
              <button
                type="button"
                onClick={() => setConfirming(false)}
                disabled={busy}
                className="btn btn-press btn-secondary disabled:opacity-60"
              >
                {t('changePassword.cancel')}
              </button>
              <button
                type="button"
                onClick={submit}
                disabled={busy}
                aria-busy={busy}
                className="btn btn-press btn-primary min-w-44 disabled:opacity-60"
              >
                {client && (busy ? <LoaderCircle size={17} aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : <KeyRound size={17} aria-hidden="true" />)}
                {t('changePassword.submit')}
              </button>
            </>
          }
        >
          {client && (
            <div className="mt-5 space-y-4">
              <ul className="border-border-subtle divide-border-subtle divide-y rounded-lg border">
                {([
                  { icon: Monitor, key: 'currentSession', tone: 'success' },
                  { icon: LogOut, key: 'otherSessions', tone: 'accent' },
                  { icon: KeyRound, key: 'nextSignIn', tone: 'accent' },
                ] as const).map(({ icon: SessionIcon, key, tone }) => {
                  return <li key={String(key)} className="flex items-center gap-3 p-4"><span className={tone === 'success' ? 'bg-success-soft text-success grid size-9 shrink-0 place-items-center rounded-lg' : 'bg-accent-soft text-accent-text grid size-9 shrink-0 place-items-center rounded-lg'}><SessionIcon size={19} aria-hidden="true" /></span><span className="text-fg-strong text-sm font-medium">{t(`changePassword.${key}`)}</span></li>
                })}
              </ul>
              {error && <Toast message={{ tone: 'error', text: error }} onDone={() => setError(null)} />}
            </div>
          )}
        </Modal>
      )}
    </>
  )
}
