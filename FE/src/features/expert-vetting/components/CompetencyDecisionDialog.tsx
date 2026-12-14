import { useState } from 'react'
import { ArrowRight, CheckCircle2, ChevronDown, CircleAlert, Loader2, XCircle } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'
import { Modal } from '@/components/ui/feedback/modal'
import { COMPETENCY_OUTCOME } from '../constants'
import { useCompetencyLabel } from '../hooks/useLabels'
import type { CompetencyAssessment, CompetencyOutcome } from '../types'

interface CompetencyDecisionDialogProps {
  reviewer?: boolean
  expertName: string
  serviceName: string
  outcome: CompetencyOutcome
  assessments: CompetencyAssessment[]
  submitting: boolean
  /** Note of an attempt the server refused, so it is not typed again */
  initialNote?: string
  onCancel: () => void
  onConfirm: (note: string) => void
}

/* Confirms the Gate 2 outcome derived from the per-competency results */
export function CompetencyDecisionDialog({
  reviewer = false,
  expertName,
  serviceName,
  outcome,
  assessments,
  submitting,
  initialNote = '',
  onCancel,
  onConfirm,
}: CompetencyDecisionDialogProps) {
  const [note, setNote] = useState(initialNote)
  const cfg = COMPETENCY_OUTCOME[outcome]
  const { t } = useTranslation(['admin', 'common', 'reviewer'])
  const label = useCompetencyLabel()
  const OutcomeIcon = outcome === 'FAIL' ? XCircle : outcome === 'NEED_MORE_INFORMATION' ? CircleAlert : CheckCircle2

  return (
    <Modal
      title={reviewer ? t('reviewer:competencyConfirmTitle') : t('admin:competency.dialog.title', { name: expertName, service: serviceName })}
      description={reviewer ? undefined : t(`admin:${cfg.notice}`)}
      size="md"
      bodyClassName="[&_h2]:font-sans [&_h2]:text-xl"
      preventClose={reviewer && submitting}
      onClose={onCancel}
      onSubmit={() => { if (!submitting) onConfirm(note) }}
      footer={
        <>
          <button
            type="button"
            disabled={reviewer && submitting}
            onClick={onCancel}
            className="btn btn-press btn-secondary"
          >
            {t('common:actions.cancel')}
          </button>
          <button
            type="submit"
            disabled={submitting}
            className={cn(
              'btn btn-press',
              outcome === 'FAIL' ? 'bg-danger text-paper' : 'btn-primary'
            )}
          >
            {submitting && <Loader2 size={16} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />}
            {t(`admin:${cfg.confirm}`)}
            {!submitting && <ArrowRight size={16} aria-hidden="true" />}
          </button>
        </>
      }
    >
      {reviewer && <div className="my-5">
        <div className="flex items-center gap-3">
          <span className={cn('grid size-10 shrink-0 place-items-center rounded-lg', outcome === 'FAIL' ? 'bg-danger-soft text-danger' : outcome === 'NEED_MORE_INFORMATION' ? 'bg-warning/10 text-warning' : 'bg-success/10 text-success')}><OutcomeIcon size={21} aria-hidden="true" /></span>
          <div className="min-w-0"><strong className="block text-sm text-fg-strong">{t(`reviewer:competencyOutcomeLabels.${outcome}`)}</strong><span className="block break-words text-sm text-fg-muted">{expertName}</span></div>
        </div>
        <p className="!mt-4 !mb-0 text-sm leading-relaxed text-fg-strong">{t(`reviewer:competencyNextSteps.${outcome}`)}</p>
      </div>}
      <details open={reviewer ? undefined : true} className={reviewer ? 'motion-details mt-4 border-t border-border-subtle pt-3' : undefined}>
        <summary className={reviewer ? '!flex min-h-10 cursor-pointer list-none items-center justify-between gap-3 !border-0 !bg-transparent !p-0 text-sm font-medium text-fg-strong !shadow-none !outline-none [&::-webkit-details-marker]:hidden' : 'hidden'}>{t('reviewer:assessmentSummary', { count: assessments.length })}{reviewer && <ChevronDown size={16} aria-hidden="true" />}</summary>
      <ul className="bg-sunken rounded-surface divide-border-subtle mt-4 divide-y px-3 text-sm">
        {assessments.map((a) => (
          <li key={a.code} className="py-2">
            <div className="flex justify-between gap-4">
              <span className="text-fg-muted">
                {label.name(a.code)}
              </span>
              <span
                className={cn(
                  'shrink-0 font-semibold',
                  a.result === 'FAIL'
                    ? 'text-danger'
                    : a.result === 'NEED_MORE_INFORMATION'
                      ? 'text-warning'
                      : 'text-fg-strong'
                )}
              >
                {a.result && t(`admin:eligibility.results.${a.result}`)}
              </span>
            </div>
            <p className="text-fg mt-1 whitespace-pre-line">{a.note}</p>
          </li>
        ))}
      </ul>
      </details>
      <details open={!reviewer || undefined} className={reviewer ? 'motion-details mt-2' : undefined}>
      {reviewer && <summary className="!flex min-h-10 cursor-pointer list-none items-center justify-between gap-3 !border-0 !bg-transparent !p-0 text-sm text-fg-muted !shadow-none !outline-none [&::-webkit-details-marker]:hidden">{t('admin:competency.dialog.noteLabel')}<ChevronDown size={16} aria-hidden="true" /></summary>}
      <label className="mt-3 flex flex-col gap-2 text-sm font-semibold">
        <span className={reviewer ? 'sr-only' : undefined}>
        {t('admin:competency.dialog.noteLabel')}
        </span>
        <textarea
          rows={2}
          maxLength={2000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t('admin:competency.dialog.placeholder')}
          className="border-border rounded-lg bg-paper placeholder:text-fg-muted resize-y border px-3 py-2 text-sm font-normal focus-visible:ring-border-subtle focus-visible:ring-2 focus-visible:outline-none"
        />
      </label>
      </details>
    </Modal>
  )
}
