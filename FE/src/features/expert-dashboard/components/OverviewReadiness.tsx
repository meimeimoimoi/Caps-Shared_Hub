import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowRight, CheckCircle2, Clock3, Circle } from 'lucide-react'
import type { ExpertContext } from '@/features/expert-context'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { CaseDisclosure } from '@/features/review-case/components/CaseDisclosure'
import { useExpertPresentation } from '../hooks/useExpertPresentation'
import { operationReadiness } from '../utils/operationReadiness'

export function OverviewReadiness({ context }: { context: ExpertContext }) {
  const { t } = useTranslation('expert')
  const display = useExpertPresentation()
  const { ready, steps, next, reasons } = operationReadiness(context)
  return (
    <CaseDisclosure
      key={String(ready)}
      defaultOpen={!ready}
      className="!rounded-2xl !shadow-none"
      title={
        <span className="flex flex-wrap items-center gap-2">
          <span>{t('operation.title')}</span>
          <StatusBadge
            status={{
              label: t(ready ? 'operation.ready' : 'operation.incomplete'),
              tone: ready ? 'success' : 'warning',
            }}
            showIndicator={false}
          />
        </span>
      }
    >
      <div className="border-border mt-4 flex items-center justify-between gap-2 border-t pt-4">
        <span className="text-sm font-medium">
          {t('operation.progress', {
            completed: steps.filter((step) => step.state === 'done').length,
            total: steps.length,
          })}
        </span>
        <HelpTip label={t('operation.title')}>{t('operation.help')}</HelpTip>
      </div>
      <ol className="divide-border mt-3 divide-y">
        {steps.map((step) => (
          <li key={step.id} className="flex items-center gap-3 py-3">
            {step.state === 'done' ? (
              <CheckCircle2
                size={19}
                className="text-success shrink-0"
                aria-hidden="true"
              />
            ) : step.state === 'waiting' ? (
              <Clock3
                size={19}
                className="text-warning shrink-0"
                aria-hidden="true"
              />
            ) : (
              <Circle
                size={19}
                className="text-fg-muted shrink-0"
                aria-hidden="true"
              />
            )}
            <span className="min-w-0 flex-1 text-sm font-medium">
              {t(`operation.steps.${step.id}`)}
            </span>
            {step.state === 'action' &&
            context.portalAccess.capabilities.includes(step.capability) ? (
              <Link
                className="text-accent-text inline-flex min-h-11 shrink-0 items-center gap-1 text-sm font-semibold"
                to={step.to}
              >
                {t('operation.complete')}
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
            ) : (
              <span className="text-fg-muted text-right text-xs">
                {t(
                  step.state === 'done'
                    ? 'operation.done'
                    : step.state === 'waiting'
                      ? 'operation.waiting'
                      : 'operation.locked'
                )}
              </span>
            )}
          </li>
        ))}
      </ol>
      {!ready && reasons.length > 0 && (
        <div className="bg-sunken mt-3 rounded-xl p-3">
          <h3 className="text-sm font-semibold">{t('operation.blockers')}</h3>
          <ul className="text-fg-muted mt-2 list-disc space-y-1 pl-4 text-sm">
            {reasons.map((reason) => (
              <li key={reason}>{display.reason(reason)}</li>
            ))}
          </ul>
        </div>
      )}
      {!ready && (
        <div className="border-border mt-4 border-t pt-4">
          {next ? (
            <Link className="btn btn-primary" to={next.to}>
              {t('operation.next')}
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
          ) : (
            <p className="text-fg-muted text-sm">{t('operation.waitNext')}</p>
          )}
        </div>
      )}
    </CaseDisclosure>
  )
}
