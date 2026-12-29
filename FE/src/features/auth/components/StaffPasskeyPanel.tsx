import {
  PRIMARY_BUTTON_CLASS,
  SECONDARY_BUTTON_CLASS,
} from '@/components/auth/EmailLoginForm'
import { CodeBoxes } from '@/components/auth/EmailCodeField'
import { useState, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useMatch } from 'react-router-dom'
import {
  ChevronDown,
  Eye,
  EyeOff,
  Mail,
  Fingerprint,
  KeyRound,
  ShieldCheck,
  Smartphone,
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
import { StaffRecovery } from './StaffRecovery'
import { Toast } from '@/components/ui/feedback/toast'

export function StaffPasskeyPanel({
  systemAdmin,
  signIn = false,
}: {
  systemAdmin: boolean
  signIn?: boolean
}) {
  const { t } = useTranslation('admin')
  const [bootstrap, setBootstrap] = useState('')
  const [status, setStatus] = useState<'done' | 'error'>()
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(signIn)
  const [recoveryOpen, setRecoveryOpen] = useState(false)
  const [visible, setVisible] = useState(false)
  const state = useStaffState()
  const enrolling = state.data === 'ENROLL'
  const windows = /Windows/i.test(navigator.userAgent)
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
    if (state.data === 'ENROLL') requestCode(false)
  }, [state.data, requestCode])
  const setup = state.data === 'ENROLL' || state.data === 'RECOVER'
  const showGuide = enrolling && bootstrap.length === 6 && !requesting
  const verified = state.data === 'VERIFIED'
  const accountPage = useMatch('/:role/account')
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
                  ? 'staffVerification.verified'
                  : state.data === 'RECOVER'
                    ? 'staffVerification.recovery'
                    : 'staffVerification.firstTime'
              )}
            </span>
            <ChevronDown
              size={17}
              aria-hidden
              className={`text-fg-muted shrink-0 transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`}
            />
          </button>
        ) : signIn && state.data === 'VERIFY' ? (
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
        {state.data === 'VERIFY' && (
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
                    {enrolling ? (
                      <>
                        <div
                          className="flex items-center justify-center gap-2 font-semibold"
                          id="staff-otp-label"
                        >
                          <Mail
                            size={18}
                            className="text-accent-text"
                            aria-hidden
                          />
                          {t('staffVerification.activationCode')}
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
                          <div
                            id="staff-otp-message"
                            role="status"
                            className={
                              signIn
                                ? 'rounded-xl border border-white/10 bg-white/[0.05] p-4 text-sm leading-relaxed text-white/85'
                                : 'bg-accent-soft rounded-xl p-4 text-sm leading-relaxed'
                            }
                          >
                            <p className="text-accent-text font-semibold">
                              {t(
                                windows
                                  ? 'staffVerification.windowsTitle'
                                  : 'staffVerification.deviceTitle'
                              )}
                            </p>
                            {windows ? (
                              <ol className="marker:text-accent-text mt-2 list-decimal space-y-1.5 pl-5 marker:font-semibold">
                                <li>
                                  {t('staffVerification.googleChoice')}{' '}
                                  <strong>Save another way</strong>{' '}
                                  {t('staffVerification.or')}{' '}
                                  <strong>Try another way</strong>.
                                </li>
                                <li>
                                  {t('staffVerification.choose')}{' '}
                                  <strong>
                                    Windows Hello or external security key
                                  </strong>
                                  .
                                </li>
                                <li>{t('staffVerification.windowsPin')}</li>
                              </ol>
                            ) : (
                              <p>{t('staffVerification.deviceGuide')}</p>
                            )}
                          </div>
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
                      </>
                    ) : (
                      <div className="grid min-w-0 flex-1 basis-60 gap-2 text-sm font-semibold">
                        <label htmlFor="staff-activation-code">
                          {t('staffVerification.restoreCode')}
                        </label>
                        <div className="relative">
                          <input
                            id="staff-activation-code"
                            ref={input}
                            type={visible ? 'text' : 'password'}
                            autoComplete="off"
                            maxLength={256}
                            value={bootstrap}
                            onChange={(event) =>
                              setBootstrap(event.target.value)
                            }
                            className={
                              signIn
                                ? 'h-11 w-full min-w-0 rounded-xl border border-white/15 bg-white/5 pr-12 pl-3 text-white outline-none focus:border-[var(--accent)]'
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
                    )}{' '}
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
                        (enrolling && (requesting || bootstrap.length !== 6))
                      }
                      onClick={() =>
                        void run(async () => {
                          await enrollStaffPasskey(bootstrap)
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
                        showGuide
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
                  <button
                    type="button"
                    className="btn btn-press bg-accent-soft text-accent-text hover:bg-accent/15 min-h-10"
                    disabled={busy}
                    onClick={() =>
                      void run(() => enrollStaffPasskey(undefined, true))
                    }
                  >
                    <Smartphone size={16} aria-hidden />
                    {t('staffVerification.addDevice')}
                  </button>
                )}
                {verified && systemAdmin && (
                  <button
                    type="button"
                    disabled={busy}
                    className="btn btn-secondary btn-press focus-visible:ring-accent min-h-10"
                    aria-expanded={recoveryOpen}
                    aria-controls="staff-recovery"
                    onClick={() => {
                      setStatus(undefined)
                      setRecoveryOpen(!recoveryOpen)
                    }}
                  >
                    <KeyRound size={17} aria-hidden />
                    {t('staffVerification.helpOthers')}
                    <ChevronDown
                      size={16}
                      aria-hidden
                      className={`transition-transform duration-300 motion-reduce:transition-none ${recoveryOpen ? 'rotate-180' : ''}`}
                    />
                  </button>
                )}
              </div>
              {verified && systemAdmin && (
                <div
                  id="staff-recovery"
                  inert={!recoveryOpen}
                  className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none ${recoveryOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}
                >
                  <div className="min-h-0 overflow-hidden">
                    {recoveryOpen && <StaffRecovery />}
                  </div>
                </div>
              )}{' '}
            </div>
          )}
        </div>
      </div>
      {status === 'error' && (
        <Toast
          placement="top"
          message={{ tone: 'error', text: t('staffVerification.error') }}
          onDone={() => setStatus(undefined)}
        />
      )}
      {status === 'done' && state.data !== 'VERIFY' && (
        <p className="text-success px-5 pb-4 text-sm" role="status">
          {t('staffVerification.done')}
        </p>
      )}
    </section>
  )
}
