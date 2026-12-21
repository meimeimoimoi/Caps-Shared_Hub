import { useEffect, useId, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { CircleCheck, Lock } from 'lucide-react'
import { usePageTitle } from '@/hooks/usePageTitle'
import { cn } from '@/lib/utils'
import { api, ApiError } from '@/lib/api-client'
import { useLinkToken } from '@/features/auth/hooks/useLinkToken'
import { LanguageToggle as AuthLanguageToggle } from '@/components/ui/layout/language-toggle'
import {
  CARD_CLASS,
  ERROR_CLASS,
  INPUT_CLASS,
  INPUT_ERROR_CLASS,
  LABEL_CLASS,
  PRIMARY_BUTTON_CLASS,
  TITLE_CLASS,
} from '@/components/auth/EmailLoginForm'

const MIN = 20
const MAX = 2000

/* A suspended account's owner explains the suspension; opened from the emailed link (#token=...) */
export default function AppealPage() {
  const { t } = useTranslation('auth')
  usePageTitle(t('appeal.title'))
  const token = useLinkToken()
  const id = useId()
  const [text, setText] = useState('')
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [reason, setReason] = useState<string | null>(null)
  const [status, setStatus] = useState<'form' | 'done' | 'invalid' | 'already'>(
    token ? 'form' : 'invalid'
  )
  const tooShort = text.trim().length < MIN

  useEffect(() => {
    if (!token) return
    const request = new AbortController()
    api.post<{ data: { reason: string | null } }>('/api/v1/auth/appeal/details', { token }, { signal: request.signal })
      .then(({ data }) => { if (!request.signal.aborted) setReason(data.reason) })
      .catch((error: unknown) => {
        if (!request.signal.aborted && error instanceof ApiError) {
          if (error.status === 401) setStatus('invalid')
          if (error.code === 'APPEAL_NOT_ALLOWED') setStatus('already')
        }
      })
    return () => request.abort()
  }, [token])

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    setTried(true)
    if (tooShort || !token) return
    setBusy(true)
    api
      .post('/api/v1/auth/appeal', { token, text: text.trim() })
      .then(() => setStatus('done'))
      .catch((e: unknown) =>
        setStatus(
          e instanceof ApiError && e.code === 'APPEAL_NOT_ALLOWED'
            ? 'already'
            : 'invalid'
        )
      )
      .finally(() => setBusy(false))
  }

  const outcome =
    status === 'form' ? null : (
      <div className="text-center" role="status">
        <div className="mb-4 flex justify-center text-[var(--accent)]">
          {status === 'done' ? (
            <CircleCheck size={40} aria-hidden="true" />
          ) : (
            <Lock size={40} aria-hidden="true" />
          )}
        </div>
        <h1 className={cn(TITLE_CLASS, 'font-sans')}>
          {t(`appeal.${status}Title`)}
        </h1>
        <p className="mb-7 text-[13px] leading-[1.6] text-[var(--body)]">
          {t(`appeal.${status}Body`)}
        </p>
        <Link
          to="/"
          className={cn(PRIMARY_BUTTON_CLASS, 'font-sans no-underline')}
        >
          {t('appeal.home')}
        </Link>
      </div>
    )

  return (
    <main className="login-material relative isolate flex min-h-svh flex-col items-center justify-center overflow-hidden bg-[var(--ui-login-canvas)] px-6 py-12 text-[var(--ui-login-text)] max-sm:pt-20">
      <div className="fixed top-[max(1rem,env(safe-area-inset-top))] right-[max(1rem,env(safe-area-inset-right))] z-50">
        <AuthLanguageToggle />
      </div>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-black/30"
      />
      <div className="relative z-2 w-full max-w-[440px]">
        <div className={CARD_CLASS}>
          {outcome ?? (
            <>
              <div className="mb-7 text-center">
                <h1 className={cn(TITLE_CLASS, 'font-sans')}>
                  {t('appeal.title')}
                </h1>
                <p className="text-[13px] leading-[1.5] text-[var(--body)]">
                  {t('appeal.description')}
                </p>
              </div>
              {reason && (
                <div className="mb-5 text-sm text-[var(--body)]">
                  <h2 className="font-semibold">{t('appeal.reason')}</h2>
                  <p className="break-words whitespace-pre-wrap">{reason}</p>
                </div>
              )}
              <form onSubmit={submit} noValidate className="font-sans">
                <div className="mb-5 text-left">
                  <label htmlFor={`${id}-text`} className={LABEL_CLASS}>
                    {t('appeal.label')}
                  </label>
                  <textarea
                    id={`${id}-text`}
                    rows={6}
                    maxLength={MAX}
                    value={text}
                    autoFocus
                    onChange={(e) => setText(e.target.value)}
                    aria-invalid={tried && tooShort ? true : undefined}
                    aria-describedby={
                      tried && tooShort ? `${id}-text-error` : undefined
                    }
                    className={cn(
                      INPUT_CLASS,
                      'h-auto resize-y py-3',
                      tried && tooShort && INPUT_ERROR_CLASS
                    )}
                  />
                  {tried && tooShort && (
                    <p id={`${id}-text-error`} className={ERROR_CLASS}>
                      {t('appeal.tooShort', { min: MIN })}
                    </p>
                  )}
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className={PRIMARY_BUTTON_CLASS}
                >
                  {busy ? t('appeal.submitting') : t('appeal.submit')}
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </main>
  )
}
