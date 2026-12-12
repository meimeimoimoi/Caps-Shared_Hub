import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Hand, LockKeyhole, Undo2, UserRound } from 'lucide-react'
import { Button } from '@/components/ui/actions/button'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { useFormatters } from '@/hooks/useFormatters'
import type { ReviewClaim } from '../types'

const HOUR_MS = 3_600_000

/**
 * Who works on the review, above the assessment: free (claim it), mine (time left, give it back) or held by
 * another reviewer (read only). Time left uses the server's expiry, never the browser clock alone.
 */
export function ClaimBar({
  current,
  canClaim,
  claimable,
  pending,
  onClaim,
  onRelease,
}: {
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

  const timeLeft = (iso: string) => {
    const hours = Math.max(0, (new Date(iso).getTime() - now) / HOUR_MS)
    return hours >= 48
      ? format.relativeTime(Math.floor(hours / 24), 'day', { numeric: 'always' })
      : hours >= 1
        ? format.relativeTime(Math.floor(hours), 'hour', { numeric: 'always' })
        : format.relativeTime(Math.max(1, Math.floor(hours * 60)), 'minute', { numeric: 'always' })
  }

  const help = (
    <HelpTip label={t('claim.helpLabel')}>
      <p>{t('claim.help')}</p>
    </HelpTip>
  )

  if (!current) {
    return (
      <div className="border-border bg-surface flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3">
        <Hand size={16} aria-hidden="true" className="text-text-muted shrink-0" />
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
      <div className="flex flex-wrap items-center gap-2 py-2">
        <UserRound size={15} aria-hidden="true" className="text-text-muted shrink-0" />
        <div className="text-text-strong flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 text-xs font-medium">
          {t('claim.mine')}
          <span className="text-text-muted font-normal">
            ·{' '}
            {current.expiresAt
              ? t('claim.expiresIn', { time: timeLeft(current.expiresAt) })
              : t('claim.waitingForExpert')}
          </span>
          {help}
        </div>
        {confirmRelease ? (
          <div role="group" aria-label={t('claim.releaseConfirm')} className="flex flex-wrap items-center gap-2">
            <span className="text-text-strong text-sm">{t('claim.releaseConfirm')}</span>
            <Button autoFocus size="sm" variant="outline" disabled={pending} onClick={() => setConfirmRelease(false)}>
              {t('claim.releaseCancel')}
            </Button>
            <Button
              size="sm"
              disabled={pending}
              onClick={() => {
                setConfirmRelease(false)
                onRelease()
              }}
            >
              {t('claim.release')}
            </Button>
          </div>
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
    <div className="border-border bg-surface-muted flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3">
      <LockKeyhole size={16} aria-hidden="true" className="text-text-muted shrink-0" />
      <div className="text-text-strong flex min-w-0 flex-1 items-center gap-1.5 text-sm font-medium">
        {t('claim.heldBy', { holder: current.holderEmail ?? t('claim.someone') })}
        {help}
      </div>
    </div>
  )
}
