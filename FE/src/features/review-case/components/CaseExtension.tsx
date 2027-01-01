import { RequiredMark } from '@/components/ui/forms/required-mark'
import { useId, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { CalendarClock, LoaderCircle, Send } from 'lucide-react'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { cn } from '@/lib/utils'
import { useCaseFormat } from '../ui'
import type { ExtensionDto } from '../types'
import { CaseStatusActions, CaseStatusNotice } from './CaseStatusCard'

// The server permits one request per case for 1–2 working days.
const MAX_DAYS = 2

function AppliedDeadline({ dueAt }: { dueAt?: string | null }) {
  const { t } = useTranslation('reviewCase')
  const f = useCaseFormat()
  return dueAt ? (
    <div className="bg-sunken/60 flex flex-wrap items-center justify-between gap-3 rounded-lg p-3 text-sm">
      <span className="text-fg flex items-center gap-2">
        <CalendarClock size={17} aria-hidden="true" />
        {t('extension.currentDeadline')}
      </span>
      <time
        dateTime={dueAt}
        className="text-fg-strong font-semibold tabular-nums"
      >
        {f.at(dueAt)}
      </time>
    </div>
  ) : null
}

/** Only the server computes the new date, using the case's working calendar. */
export function ExtensionForm({
  busy,
  onSubmit,
  deliveryDeadline,
}: {
  busy: boolean
  onSubmit: (days: number, reason: string) => void
  deliveryDeadline?: string | null
}) {
  const { t } = useTranslation('reviewCase')
  const id = useId()
  const [days, setDays] = useState(1)
  const [reason, setReason] = useState('')
  return (
    <form
      className="space-y-5"
      onSubmit={(e: FormEvent) => {
        e.preventDefault()
        if (!busy && reason.trim()) onSubmit(days, reason.trim())
      }}
    >
      <AppliedDeadline dueAt={deliveryDeadline} />
      <fieldset disabled={busy}>
        <legend className="text-fg-strong mb-3 flex items-center gap-2 text-sm font-semibold">
          {t('extension.days')}
          <HelpTip label={t('extension.title')}>{t('extension.help')}</HelpTip>
        </legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {Array.from({ length: MAX_DAYS }, (_, i) => i + 1).map((n) => (
            <label
              key={n}
              className={cn(
                'border-border-control has-focus-visible:outline-accent flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border px-4 py-3 text-sm transition-colors has-focus-visible:outline-2 has-disabled:cursor-not-allowed has-disabled:opacity-60',
                days === n
                  ? 'border-accent bg-accent-soft text-accent-text font-semibold'
                  : 'bg-paper text-fg-strong hover:bg-sunken'
              )}
            >
              <input
                type="radio"
                name={`${id}-days`}
                value={n}
                checked={days === n}
                onChange={() => setDays(n)}
                className="accent-accent size-4 shrink-0"
              />
              {t('extension.dayOption', { count: n })}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="space-y-2">
        <label
          htmlFor={`${id}-reason`}
          className="text-fg-strong block text-sm font-semibold"
        >
          {t('extension.reasonLabel')}{' '}
          <RequiredMark />
        </label>
        <textarea
          id={`${id}-reason`}
          required
          disabled={busy}
          rows={3}
          maxLength={4000}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={t('extension.reasonPlaceholder')}
          className="border-border-control bg-paper text-fg-strong focus:border-accent focus-visible:ring-accent/20 w-full resize-y rounded-lg border px-3 py-3 text-sm outline-none focus-visible:ring-2 disabled:opacity-60"
        />
      </div>
      {/* Plain lines, not a box: this already sits inside the status card */}
      <div className="text-fg space-y-2 text-sm leading-relaxed">
        <p>
          <strong className="text-success">{t('extension.ifAccepted')}</strong>{' '}
          {t('extension.acceptedEffect', { count: days })}
        </p>
        <p>
          <strong className="text-fg-strong">
            {t('extension.ifDeclined')}
          </strong>{' '}
          {t('extension.unchangedEffect')}
        </p>
      </div>
      <CaseStatusActions>
        <button
          type="submit"
          disabled={busy || !reason.trim()}
          aria-busy={busy}
          className="btn btn-primary min-w-44 disabled:opacity-60"
        >
          {busy ? (
            <LoaderCircle
              size={17}
              aria-hidden="true"
              className="animate-spin motion-reduce:animate-none"
            />
          ) : (
            <Send size={17} aria-hidden="true" />
          )}
          {t('extension.ask')}
        </button>
      </CaseStatusActions>
    </form>
  )
}

/** Experts see the request; only a client callback exposes decision actions. */
export function ExtensionStatus({
  extension,
  busy,
  onDecide,
  deliveryDeadline,
  bare = false,
}: {
  extension: ExtensionDto
  busy?: boolean
  onDecide?: (accept: boolean) => void
  deliveryDeadline?: string | null
  bare?: boolean
}) {
  const { t } = useTranslation('reviewCase')
  const f = useCaseFormat()
  const pending = extension.decision === null
  const accepted = extension.decision === 'EXTENSION_ACCEPTED'
  return (
    <div
      className={cn(
        'space-y-4 text-sm',
        !bare && 'paper border-border-subtle rounded-2xl border p-5 md:p-6'
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-fg-strong flex items-center gap-2 font-semibold">
          {t('extension.asked', { count: extension.days })}
          <HelpTip label={t('extension.title')}>{t('extension.help')}</HelpTip>
        </div>
        <span
          className={cn(
            'rounded-md px-2.5 py-1.5 text-xs font-semibold',
            pending
              ? 'bg-warning-soft text-warning'
              : accepted
                ? 'bg-success-soft text-success'
                : 'bg-sunken text-fg'
          )}
        >
          {t(
            pending
              ? 'extension.pendingBadge'
              : accepted
                ? 'extension.acceptedBadge'
                : 'extension.declinedBadge'
          )}
        </span>
      </div>
      <AppliedDeadline dueAt={deliveryDeadline} />
      <CaseStatusNotice
        tone={accepted ? 'success' : pending ? 'warning' : 'info'}
      >
        {t(
          pending
            ? onDecide
              ? 'extension.pendingClient'
              : 'extension.pendingExpert'
            : accepted
              ? 'extension.accepted'
              : 'extension.declined'
        )}
      </CaseStatusNotice>
      <details open={pending && !!onDecide}>
        <summary className="text-fg-strong focus-visible:outline-accent cursor-pointer font-semibold">
          {t('extension.requestDetails')}
        </summary>
        <div className="mt-3 space-y-2">
          <p className="text-fg break-words whitespace-pre-wrap">
            {extension.reason}
          </p>
          <p className="text-fg-muted text-xs">
            <time dateTime={extension.requestedAt}>
              {t('extension.requestedAt', { at: f.at(extension.requestedAt) })}
            </time>
          </p>
        </div>
      </details>
      {pending && onDecide && (
        <CaseStatusActions>
          <button
            type="button"
            disabled={busy}
            onClick={() => onDecide(false)}
            className="btn btn-secondary disabled:opacity-60"
          >
            {t('extension.decline')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onDecide(true)}
            className="btn btn-primary disabled:opacity-60"
          >
            {t('extension.accept')}
          </button>
        </CaseStatusActions>
      )}
    </div>
  )
}
