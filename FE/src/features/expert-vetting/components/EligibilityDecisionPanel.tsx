import { useTranslation } from 'react-i18next'
import { ArrowRight, Check, Clock, TriangleAlert } from 'lucide-react'
import { cn } from '@/lib/utils'
import { APPLICATION_STATUS } from '@/lib/constants'
import { ELIGIBILITY_OUTCOME } from '../constants'
import type { EligibilityOutcome } from '../types'
import { HelpTip } from '@/components/ui/feedback/help-tip'

interface EligibilityDecisionPanelProps {
  compact?: boolean
  outcome: EligibilityOutcome
  /** Why the decision cannot be confirmed yet; empty when ready */
  blockers: { text: string; tone?: 'warning' }[]
  disabled: boolean
  onConfirm: () => void
}

const tone = {
  // Buttons use the shared button tokens: accent to approve, danger to reject, neutral to ask for more
  success: { chip: 'bg-accent-soft text-accent-text', button: 'btn-primary' },
  warning: { chip: 'bg-warning/10 text-warning', button: 'btn-secondary' },
  danger: { chip: 'bg-danger/10 text-danger', button: 'btn-danger' },
} as const

/** Gate 1 footer: the outcome the results lead to, what still blocks it, and the matching confirm action */
export function EligibilityDecisionPanel({ outcome, blockers, disabled, onConfirm, compact = false }: EligibilityDecisionPanelProps) {
  const { t } = useTranslation('admin')
  const config = ELIGIBILITY_OUTCOME[outcome]
  const style = tone[config.tone]
  const ready = blockers.length === 0

  return (
    <section aria-label={t('eligibility.outcomeLabel')} className="border-border bg-surface mt-3 flex flex-wrap items-center gap-x-5 gap-y-3 rounded-2xl border px-5 py-4">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className={compact ? 'font-semibold text-text-strong' : 'text-text-muted'}>{t('eligibility.outcomeLabel')}</span>
          {compact && !ready ? <span className="text-xs text-text-muted">{t('eligibility.awaitingConclusion')}</span> : <span className={cn('rounded-md px-2 py-0.5 text-xs font-semibold', ready ? style.chip : 'bg-surface-muted text-text-muted')}>
            {APPLICATION_STATUS[outcome].label}
          </span>}
          {compact && blockers.length > 1 && <HelpTip label={t('eligibility.outcomeLabel')}><ul>{blockers.map(({ text }) => <li key={text}>{text}</li>)}</ul></HelpTip>}
        </div>
        <ul className="mt-1.5 space-y-0.5 text-xs leading-5">
          {ready ? (
            <li className="text-text-muted inline-flex items-center gap-1.5"><Check size={13} aria-hidden="true" className="text-accent-text" />{t('eligibility.readyShort')}</li>
          ) : (
            (compact ? blockers.slice(0, 1) : blockers).map(({ text, tone: blockerTone }) => (
              <li key={text} className={cn('flex items-start gap-1.5 [&>svg]:mt-1 [&>svg]:shrink-0', !compact && blockerTone === 'warning' ? 'text-warning' : 'text-text-muted')}>
                {blockerTone === 'warning' ? <TriangleAlert size={13} aria-hidden="true" /> : <Clock size={13} aria-hidden="true" />}
                {text}
              </li>
            ))
          )}
        </ul>
      </div>
      <button
        type="button"
        disabled={disabled}
        onClick={onConfirm}
        className={cn('btn btn-press h-9 shrink-0 gap-1.5 px-3.5 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:ring-offset-2', style.button)}
      >
        {t(compact && !ready ? 'eligibility.confirmConclusion' : config.confirm)}
        <ArrowRight size={14} aria-hidden="true" />
      </button>
    </section>
  )
}
