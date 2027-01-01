import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CircleAlert, Clock3, Hand, LockKeyhole, Undo2, UserRound } from 'lucide-react'
import { Button } from '@/components/ui/actions/button'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { Modal } from '@/components/ui/feedback/modal'
import { useFormatters } from '@/hooks/useFormatters'
import { cn } from '@/lib/utils'
import type { ReviewClaim } from '../types'

/**
 * Who works on the review, above the assessment: free (claim it), mine (time left, give it back) or held by
 * another reviewer (read only). Time left uses the server's expiry, never the browser clock alone.
 */
export function ClaimBar({
  className,
  current,
  canClaim,
  claimable,
  pending,
  onClaim,
  onRelease,
}: {
  className?: string
  current: ReviewClaim | null
  canClaim: boolean
  /** The review waits for a decision or for the expert; otherwise nothing is shown */
  claimable: boolean
  pending: boolean
  onClaim: () => void
  onRelease: () => void
}) {
  const { t } = useTranslation('admin')
  const format = useFormatters()
  const [now, setNow] = useState(() => Date.now())
  const [confirmRelease, setConfirmRelease] = useState(false)
  // Refresh the time left every minute so an open tab never shows an expired hold as active
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])
  if (!claimable && !current) return null

  const expired = !!current?.expiresAt && Date.parse(current.expiresAt) <= now
  const expiry = current && <div className="flex items-center gap-2 text-xs text-text-muted">
    <Clock3 size={15} aria-hidden="true" className="shrink-0" />
    {current.expiresAt ? <span className={expired ? 'text-warning' : undefined}>{t(expired ? 'claim.expiredHold' : 'claim.holdUntil')} <time dateTime={current.expiresAt} className="ml-1 font-medium tabular-nums">{format.timestamp(current.expiresAt, 'Asia/Ho_Chi_Minh', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}</time></span> : <span>{t('claim.waitingForExpert')}</span>}
  </div>

  const help = (
    <HelpTip label={t('claim.helpLabel')}>
      <p>{t('claim.help')}</p>
    </HelpTip>
  )

  if (!current) {
    return (
      <div className={cn('border-border bg-surface flex flex-wrap items-center gap-3 rounded-2xl border px-4 py-3', className)}>
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-muted text-text-muted"><Hand size={17} aria-hidden="true" /></span>
        <div className="text-text-strong flex min-w-0 flex-1 items-center gap-1.5 text-sm font-medium">
          {t('claim.free')}
          {help}
        </div>
        {canClaim && (
          <Button size="sm" disabled={pending} onClick={onClaim}>
            {t('claim.take')}
          </Button>
        )}
      </div>
    )
  }

  if (current.heldByMe) {
    return (
      <div className={cn('border-border bg-surface flex flex-wrap items-center gap-4 rounded-2xl border px-4 py-3', className)}>
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent-text"><UserRound size={17} aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-text-strong">{t('claim.mine')}{help}</div>
          {expiry}
        </div>
        {confirmRelease ? (
          <Modal
            title={
              <span className="flex items-center gap-3 font-sans text-lg font-semibold leading-snug">
                <span className="bg-accent-soft text-accent-text grid size-10 shrink-0 place-items-center rounded-xl">
                  <Undo2 size={20} aria-hidden />
                </span>
                {t('claim.releaseConfirm')}
              </span>
            }
            onClose={() => setConfirmRelease(false)}
            preventClose={pending}
            size="md"
            footer={
              <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={pending}
                  onClick={() => setConfirmRelease(false)}
                >
                  {t('claim.releaseCancel')}
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={pending}
                  onClick={() => {
                    if (pending) return
                    setConfirmRelease(false)
                    onRelease()
                  }}
                >
                  {t('claim.release')}
                </button>
              </div>
            }
          >
            <p className="mt-3 text-sm leading-relaxed text-text-muted">{t('claim.releaseNext')}</p>
            <div className="mt-4 flex items-start gap-3 rounded-xl border border-warning/20 bg-warning/5 p-4 text-sm leading-relaxed">
              <CircleAlert size={18} aria-hidden className="text-warning mt-0.5 shrink-0" />
              <div className="grid gap-1">
                <strong className="text-text-strong font-semibold">{t('claim.releaseUnsaved')}</strong>
                <span className="text-text-muted">{t('claim.releaseSaved')}</span>
              </div>
            </div>
          </Modal>
        ) : (
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => setConfirmRelease(true)}>
            <Undo2 size={14} aria-hidden="true" />
            {t('claim.release')}
          </Button>
        )}
      </div>
    )
  }

  return (
    <div className={cn('border-border bg-surface flex flex-wrap items-center gap-3 rounded-2xl border px-4 py-3', className)}>
      <LockKeyhole size={16} aria-hidden="true" className="text-text-muted shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="text-text-strong flex flex-wrap items-center gap-1.5 text-sm font-medium">{t('claim.heldBy', { holder: current.holderEmail ?? t('claim.someone') })}{help}</div>
        {expiry}
      </div>
    </div>
  )
}
