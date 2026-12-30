import { HelpTip } from '@/components/ui/feedback/help-tip'
import { toUser } from '../api/authApi'
import { useAuthStore } from '../store/authStore'
import {
  PRIMARY_BUTTON_CLASS,
  SECONDARY_BUTTON_CLASS,
} from '@/components/auth/EmailLoginForm'
import { CodeBoxes } from '@/components/auth/EmailCodeField'
import { useState, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useMatch, useLocation } from 'react-router-dom'
import {
  ChevronDown,
  Copy,
  Check,
  ArrowLeft,
  Eye,
  EyeOff,
  Mail,
  Fingerprint,
  KeyRound,
  ShieldCheck,
  Smartphone,
  UsersRound,
  Plus,
  RefreshCw,
} from 'lucide-react'
import { useStaffPrompt } from '@/lib/staff-prompt'
import { useStaffState } from '../hooks/useStaffState'
import {
  api,
  ApiError,
  enrollStaffPasskey,
  verifyStaffPasskey,
} from '@/lib/api-client'
import { useMutation } from '@tanstack/react-query'
import { StaffRecovery, StaffRequest, useRecoveryQueue } from './StaffRecovery'
import { Toast } from '@/components/ui/feedback/toast'

export function StaffPasskeyPanel({
  systemAdmin,
  signIn = false,
  onBackupMode,
}: {
  systemAdmin: boolean
  signIn?: boolean
  onBackupMode?: (active: boolean) => void
}) {
  const { t } = useTranslation('admin')
  const [bootstrap, setBootstrap] = useState('')
  const [status, setStatus] = useState<'done' | 'error'>()
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(signIn || systemAdmin)
  const [recoveryOpen, setRecoveryOpen] = useState(false)
  const [visible, setVisible] = useState(false)
  const state = useStaffState()
  const [recoverAdmin, setRecoverAdmin] = useState(false)
  const [backup, setBackup] = useState('')
  const [issued, setIssued] = useState('')
  const recovering =
    state.data === 'RECOVER' || (recoverAdmin && state.data === 'VERIFY')
  const enrolling = state.data === 'ENROLL' || recovering
  const [copied, setCopied] = useState(false)
  const [confirmIssue, setConfirmIssue] = useState(false)
  const [showIssued, setShowIssued] = useState(false)
  const [resetCode, setResetCode] = useState(0)
  const [cooldown, setCooldown] = useState(0)
  useEffect(() => {
    if (cooldown <= 0) return
    const timer = window.setTimeout(() => setCooldown((s) => s - 1), 1000)
    return () => clearTimeout(timer)
  }, [cooldown])
  const {
    mutate: requestCode,
    isPending: requesting,
    error: deliveryError,
    variables: resending,
  } = useMutation({
    mutationFn: (resend: boolean) =>
      api.post<void>('/api/v1/auth/staff-verification/activation', undefined, {
        params: { resend },
      }),
    retry: false,
    onSuccess: (_, resend) => {
      if (resend) setCooldown(60)
    },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 429) setCooldown(60)
    },
  })
  useEffect(() => {
    if (enrolling) requestCode(false)
  }, [enrolling, requestCode])
  const setup = enrolling
  const showGuide = enrolling && bootstrap.length === 6 && !requesting
  const verified = state.data === 'VERIFIED'
  const accountPage = useMatch('/:role/account')
  const location = useLocation()
  const queue = useRecoveryQueue(
    !!accountPage && verified && systemAdmin && !recoveryOpen
  )
  useEffect(() => {
    if (
      accountPage &&
      location.hash === '#staff-recovery' &&
      verified &&
      systemAdmin
    ) {
      setOpen(true)
      setRecoveryOpen(true)
      const timer = setTimeout(
        () =>
          document
            .getElementById('staff-recovery')
            ?.scrollIntoView({ block: 'center' }),
        300
      )
      return () => clearTimeout(timer)
    }
  }, [location.key, verified, systemAdmin, !!accountPage])
  const register = useStaffPrompt((s) => s.register)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!register) return
    setOpen(true)
    if (open) {
      input.current?.focus()
      useStaffPrompt.setState({ register: false })
    }
  }, [register, open])
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true)
    setStatus(undefined)
    try {
      await action()
      setStatus('done')
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      setStatus('error')
    } finally {
      setBusy(false)
    }
  }
  if (state.isPending || (verified && (!accountPage || signIn))) return null

  return (
    <section
      className={
        signIn
          ? 'text-white [&_.text-accent-text]:text-[var(--link)] [&_.text-fg-muted]:text-white/75 [&_ol_li::marker]:text-[var(--link)] [&_strong]:text-white'
          : 'bg-surface border-border-subtle mb-5 rounded-xl border shadow-sm'
      }
    >
      <div
        className={
          signIn
            ? 'grid gap-4'
            : 'flex flex-wrap items-center gap-2 p-3 sm:px-5'
        }
      >
        {signIn && setup ? null : setup || verified ? (
          <button
            type="button"
            aria-expanded={open}
            aria-controls="staff-controls"
            className="group focus-visible:ring-accent flex min-h-10 min-w-0 flex-1 basis-52 items-center gap-3 rounded-lg text-left font-semibold outline-none focus-visible:ring-2"
            onClick={() => {
              setOpen(!open)
              setRecoveryOpen(false)
              setVisible(false)
              setIssued('')
              setConfirmIssue(false)
              setBootstrap('')
              setStatus(undefined)
            }}
          >
            <span className="bg-accent-soft text-accent-text grid size-10 shrink-0 place-items-center rounded-xl">
              <ShieldCheck size={21} aria-hidden />
            </span>
            <span className="group-hover:text-accent-text">
              {t(
                verified
                  ? systemAdmin
                    ? 'staffVerification.securityTitle'
                    : 'staffVerification.verified'
                  : state.data === 'RECOVER'
                    ? 'staffVerification.recovery'
                    : 'staffVerification.firstTime'
              )}
            </span>
            <ChevronDown
              size={17}
              aria-hidden
              className={`text-fg-muted ml-auto shrink-0 transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`}
            />
          </button>
        ) : signIn && state.data === 'VERIFY' && !recovering ? (
          <p className="text-fg-muted text-center">
            {t('staffVerification.signInHint')}
          </p>
        ) : (
          <div
            className="flex min-w-0 flex-1 basis-64 items-center gap-3"
            role="status"
          >
            <span className="bg-accent-soft text-accent-text grid size-10 shrink-0 place-items-center rounded-xl">
              <ShieldCheck size={21} aria-hidden />
            </span>
            <span className="font-semibold">
              {t(
                state.data === 'CONTACT_ADMIN'
                  ? 'staffVerification.contactAdmin'
                  : state.isError
                    ? 'staffVerification.error'
                    : state.data === 'VERIFY'
                      ? status === 'done'
                        ? 'staffVerification.deviceReady'
                        : 'staffVerification.unlock'
                      : 'staffVerification.title'
              )}
            </span>
          </div>
        )}
        {state.isError && (
          <button
            className={signIn ? SECONDARY_BUTTON_CLASS : 'btn btn-secondary'}
            onClick={() => void state.refetch()}
          >
            {t('identityHolds.retry')}
          </button>
        )}
        {state.data === 'VERIFY' && !recovering && (
          <button
            type="button"
            disabled={busy}
            className={
              signIn
                ? PRIMARY_BUTTON_CLASS + ' min-h-12'
                : 'btn btn-primary btn-press w-full sm:w-auto'
            }
            onClick={() =>
              void run(async () => {
                await verifyStaffPasskey()
                if (signIn) {
                  const result = await state.refetch()
                  if (result.data !== 'VERIFIED')
                    throw new Error('Verification incomplete')
                } else window.location.reload()
              })
            }
          >
            <Fingerprint size={17} aria-hidden />
            {t(
              busy
                ? 'staffVerification.verifying'
                : 'staffVerification.verifyNow'
            )}
          </button>
        )}
      </div>
      <div
        id="staff-controls"
        inert={!open}
        className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none ${open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}
      >
        <div className="min-h-0 overflow-hidden">
          {(setup || verified) && (
            <div
              className={
                signIn
                  ? 'space-y-4'
                  : verified && systemAdmin
                    ? 'border-border-subtle border-t px-4 sm:px-5'
                    : 'border-border-subtle space-y-4 border-t p-4 sm:p-5'
              }
            >
              <div
                className={
                  enrolling
                    ? signIn
                      ? 'grid min-w-0 grid-cols-1 gap-4'
                      : 'mx-auto grid max-w-sm gap-4'
                    : 'flex flex-wrap items-end gap-3'
                }
              >
                {setup && (
                  <>
                    {recoverAdmin && (
                      <div className="grid min-w-0 gap-2 text-sm font-semibold">
                        <div className="flex items-center gap-2">
                          <label htmlFor="staff-activation-code">
                            {t('staffVerification.restoreCode')}
                          </label>
                          <HelpTip label={t('staffVerification.findBackup')}>
                            {t('staffVerification.backupOrigin')}
                          </HelpTip>
                        </div>
                        <div className="relative">
                          <input
                            id="staff-activation-code"
                            type={visible ? 'text' : 'password'}
                            autoComplete="off"
                            placeholder={t(
                              'staffVerification.backupPlaceholder'
                            )}
                            spellCheck={false}
                            maxLength={64}
                            value={backup}
                            onChange={(event) =>
                              setBackup(
                                event.target.value
                                  .replace(/[\s-]/g, '')
                                  .toUpperCase()
                              )
                            }
                            className={
                              signIn
                                ? 'h-11 w-full min-w-0 rounded-xl border border-white/15 bg-white/5 pr-12 pl-3 font-mono text-sm text-white outline-none focus:border-[var(--accent)]'
                                : 'border-border-control focus:border-accent focus:ring-accent/15 h-11 w-full min-w-0 rounded-lg border pr-12 pl-3 font-normal outline-none focus:ring-2'
                            }
                          />
                          <button
                            type="button"
                            onClick={() => setVisible((v) => !v)}
                            aria-label={t(
                              visible
                                ? 'staffVerification.hideCode'
                                : 'staffVerification.showCode'
                            )}
                            className="text-fg-muted hover:text-accent-text focus-visible:ring-accent absolute inset-y-0 right-0 grid w-11 place-items-center rounded-lg focus-visible:ring-2"
                          >
                            {visible ? (
                              <EyeOff size={18} aria-hidden />
                            ) : (
                              <Eye size={18} aria-hidden />
                            )}
                          </button>
                        </div>
                      </div>
                    )}
                    <div
                      className="flex items-center gap-2 text-sm font-semibold"
                      id="staff-otp-label"
                    >
                      <Mail
                        size={18}
                        className="text-accent-text"
                        aria-hidden
                      />
                      {t(
                        recovering
                          ? 'staffVerification.emailOtp'
                          : 'staffVerification.activationCode'
                      )}
                    </div>
                    <CodeBoxes
                      dark={signIn}
                      key={String(open) + ':' + resetCode}
                      id="staff-otp"
                      firstInput={input}
                      code={bootstrap}
                      setCode={setBootstrap}
                      busy={busy || requesting}
                    />
                    {showGuide ? (
                      <p
                        id="staff-otp-message"
                        role="status"
                        className="text-fg-muted text-center text-sm leading-relaxed"
                      >
                        {t('staffVerification.deviceGuide')}
                      </p>
                    ) : (
                      <p
                        id="staff-otp-message"
                        role="status"
                        className="text-fg-muted text-center text-sm"
                      >
                        {t(
                          requesting
                            ? 'staffVerification.requesting'
                            : resending && !deliveryError
                              ? 'staffVerification.resent'
                              : deliveryError instanceof ApiError &&
                                  deliveryError.status === 429
                                ? 'staffVerification.cooldown'
                                : deliveryError
                                  ? 'staffVerification.deliveryFailed'
                                  : 'staffVerification.checkEmail'
                        )}
                      </p>
                    )}

                    <button
                      type="button"
                      className={
                        signIn
                          ? PRIMARY_BUTTON_CLASS + ' min-h-12'
                          : 'btn btn-primary min-h-11'
                      }
                      disabled={
                        busy ||
                        !bootstrap ||
                        (recoverAdmin && !/^[0-9A-F]{48}$/.test(backup)) ||
                        (enrolling && (requesting || bootstrap.length !== 6))
                      }
                      onClick={() =>
                        void run(async () => {
                          const previousScope =
                            useAuthStore.getState().sessionScope
                          const { session } = await enrollStaffPasskey(
                            recoverAdmin ? backup + ':' + bootstrap : bootstrap
                          )
                          if (recovering) {
                            const auth = useAuthStore.getState()
                            if (auth.sessionScope !== previousScope) return
                            if (
                              !session?.accessToken ||
                              session.user.userId !== auth.user?.id
                            )
                              throw new Error('Missing replacement session')
                            setBootstrap('')
                            setBackup('')
                            setVisible(false)
                            auth.setSession(
                              toUser(session.user),
                              session.accessToken
                            )
                            return
                          }
                          setVisible(false)
                          setBootstrap('')
                          if (!signIn) setOpen(false)
                          const result = await state.refetch()
                          if (!signIn && result.data === 'VERIFIED')
                            window.location.reload()
                        })
                      }
                    >
                      <KeyRound size={16} aria-hidden />
                      {t(
                        recovering
                          ? 'staffVerification.replaceKey'
                          : showGuide
                            ? 'staffVerification.continueDevice'
                            : 'staffVerification.enroll'
                      )}
                    </button>
                    {enrolling && (
                      <button
                        type="button"
                        className="text-accent-text disabled:text-fg-muted justify-self-center text-sm font-semibold hover:underline disabled:no-underline"
                        disabled={requesting || busy || cooldown > 0}
                        onClick={() =>
                          requestCode(true, {
                            onSuccess: () => {
                              setBootstrap('')
                              setResetCode((n) => n + 1)
                              setStatus(undefined)
                              requestAnimationFrame(() =>
                                input.current?.focus()
                              )
                            },
                          })
                        }
                      >
                        {cooldown > 0
                          ? t('verify.resendIn', {
                              ns: 'auth',
                              seconds: cooldown,
                            })
                          : t('staffVerification.resend')}
                      </button>
                    )}
                  </>
                )}
                {verified && (
                  <div
                    className={
                      systemAdmin
                        ? 'grid w-full grid-cols-1 items-center gap-3 py-3.5 sm:grid-cols-[1fr_auto]'
                        : ''
                    }
                  >
                    {systemAdmin && (
                      <div className="flex items-center gap-3 font-medium">
                        <span className="bg-sunken text-fg-muted grid size-9 shrink-0 place-items-center rounded-lg">
                          <Smartphone size={18} aria-hidden />
                        </span>
                        {t('staffVerification.myDevices')}
                      </div>
                    )}
                    <button
                      type="button"
                      className="btn btn-secondary btn-press min-h-10 sm:min-w-44"
                      disabled={busy}
                      onClick={() =>
                        void run(() => enrollStaffPasskey(undefined, true))
                      }
                    >
                      <Plus size={17} aria-hidden />
                      {t('staffVerification.addDevice')}
                    </button>
                  </div>
                )}
              </div>
              {verified && systemAdmin && (
                <section className="border-border-subtle border-t">
                  <div className="grid w-full grid-cols-1 items-center gap-3 py-3.5 sm:grid-cols-[1fr_auto]">
                    <div className="flex items-center gap-3 font-medium">
                      <span className="bg-sunken text-fg-muted grid size-9 shrink-0 place-items-center rounded-lg">
                        <KeyRound size={18} aria-hidden />
                      </span>
                      {t('staffVerification.backupTitle')}
                      <HelpTip label={t('staffVerification.backupTitle')}>
                        {t('staffVerification.backupPurpose')}
                      </HelpTip>
                    </div>
                    {!issued && !confirmIssue && (
                      <button
                        type="button"
                        disabled={busy}
                        className="btn btn-secondary btn-press min-h-10 sm:min-w-44"
                        onClick={() => {
                          setConfirmIssue(true)
                          setStatus(undefined)
                        }}
                      >
                        <RefreshCw size={16} aria-hidden />
                        {t('staffVerification.issueBackup')}
                      </button>
                    )}
                  </div>
                  {confirmIssue && (
                    <div className="bg-sunken grid gap-3 rounded-xl p-4">
                      <p className="text-sm">
                        {t('staffVerification.confirmBackup')}
                      </p>
                      <div className="flex flex-wrap justify-end gap-2">
                        <button
                          type="button"
                          className="btn btn-secondary"
                          disabled={busy}
                          onClick={() => setConfirmIssue(false)}
                        >
                          {t('staffVerification.cancel')}
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={busy}
                          onClick={() =>
                            void run(async () => {
                              const response = await api.post<{ data: string }>(
                                '/api/v1/auth/staff-verification/backup',
                                {}
                              )
                              setCopied(false)
                              setShowIssued(false)
                              setIssued(response.data)
                              setConfirmIssue(false)
                            })
                          }
                        >
                          {t('staffVerification.verifyIssue')}
                        </button>
                      </div>
                    </div>
                  )}
                  {issued && (
                    <div className="bg-accent-soft grid min-w-0 gap-3 rounded-xl p-4">
                      <p role="status" className="text-sm">
                        {t('staffVerification.saveBackup')}
                      </p>
                      <div className="bg-surface flex min-w-0 items-center gap-2 rounded-lg p-3">
                        <code className="min-w-0 flex-1 break-all select-all">
                          {showIssued ? issued : '•••• •••• •••• ••••'}
                        </code>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          aria-label={t(
                            showIssued
                              ? 'staffVerification.hideCode'
                              : 'staffVerification.showCode'
                          )}
                          onClick={() => setShowIssued(!showIssued)}
                        >
                          {showIssued ? (
                            <EyeOff size={16} />
                          ) : (
                            <Eye size={16} />
                          )}
                        </button>
                      </div>
                      <div className="flex flex-wrap justify-end gap-2">
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(issued)
                              setCopied(true)
                            } catch {
                              setShowIssued(true)
                            }
                          }}
                        >
                          {copied ? <Check size={16} /> : <Copy size={16} />}
                          {t(
                            copied
                              ? 'staffVerification.copiedBackup'
                              : 'staffVerification.copyBackup'
                          )}
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={() => {
                            setIssued('')
                            setStatus(undefined)
                          }}
                        >
                          {t('staffVerification.savedBackup')}
                        </button>
                      </div>
                    </div>
                  )}
                </section>
              )}
              {verified && systemAdmin && (
                <div className="border-border-subtle border-t">
                  <div className="grid w-full grid-cols-1 items-center gap-3 py-3.5 sm:grid-cols-[1fr_auto]">
                    <div className="flex items-center gap-3 font-medium">
                      <span className="bg-accent-soft text-accent-text grid size-9 shrink-0 place-items-center rounded-lg">
                        <UsersRound size={19} aria-hidden />
                      </span>
                      <span>{t('staffVerification.helpOthers')}</span>
                      {queue.data?.length ? (
                        <span className="bg-accent-soft text-accent-text inline-flex min-h-6 min-w-6 shrink-0 items-center justify-center rounded-full px-2 text-xs font-semibold tabular-nums">
                          {queue.data.length}
                        </span>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      className="btn btn-primary btn-press focus-visible:ring-accent min-h-10 outline-none! focus-visible:ring-2 focus-visible:ring-offset-2 sm:min-w-44"
                      aria-expanded={recoveryOpen}
                      aria-controls="staff-recovery"
                      onClick={() => {
                        setStatus(undefined)
                        setRecoveryOpen(!recoveryOpen)
                      }}
                    >
                      {t(
                        recoveryOpen
                          ? 'staffVerification.hideQueue'
                          : 'staffVerification.showQueue'
                      )}
                      <ChevronDown
                        size={16}
                        aria-hidden
                        className={`transition-transform duration-300 motion-reduce:transition-none ${recoveryOpen ? 'rotate-180' : ''}`}
                      />
                    </button>
                  </div>
                  <div
                    id="staff-recovery"
                    inert={!recoveryOpen}
                    className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none ${recoveryOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}
                  >
                    <div className="min-h-0 overflow-hidden">
                      {recoveryOpen && (
                        <div className="pb-4">
                          <StaffRecovery />
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      {signIn &&
        !systemAdmin &&
        (state.data === 'VERIFY' || state.data === 'CONTACT_ADMIN') && (
          <StaffRequest disabled={busy} />
        )}
      {signIn && systemAdmin && state.data === 'VERIFY' && (
        <button
          type="button"
          disabled={busy}
          className="mx-auto mt-4 flex items-center justify-center gap-2 text-sm font-semibold text-white/85 hover:text-white hover:underline"
          onClick={() => {
            setRecoverAdmin(!recoverAdmin)
            onBackupMode?.(!recoverAdmin)
            setBackup('')
            setBootstrap('')
            setStatus(undefined)
            setVisible(false)
          }}
        >
          {recoverAdmin && <ArrowLeft size={16} aria-hidden />}
          {t(
            recoverAdmin
              ? 'staffVerification.backToVerify'
              : 'staffVerification.useBackup'
          )}
        </button>
      )}
      {status === 'error' && (
        <Toast
          placement="top"
          message={{ tone: 'error', text: t('staffVerification.error') }}
          onDone={() => setStatus(undefined)}
        />
      )}
      {status === 'done' && !issued && state.data !== 'VERIFY' && (
        <p className="text-success px-5 pb-4 text-sm" role="status">
          {t('staffVerification.done')}
        </p>
      )}
    </section>
  )
}
