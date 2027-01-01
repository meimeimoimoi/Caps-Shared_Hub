import { useTranslation } from 'react-i18next'
import {
  CalendarClock,
  Lock,
  ShieldAlert,
  ShieldCheck,
  UserRound,
} from 'lucide-react'
import { MarginNote } from '@/components/ui/display/margin-note'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { REVIEW_RESULT } from '@/lib/constants'
import { cn } from '@/lib/utils'
import type { ReviewCase, ReviewResult } from '../types'
import { useCaseFormat } from '../ui'

/** Delivered conclusions and supporting references, kept separate from acceptance actions. */
export function ReviewResultView({
  result,
  caseId,
  expert,
}: {
  result: ReviewResult
  caseId: string
  expert: ReviewCase['expert']
}) {
  const { t } = useTranslation('reviewCase')
  const f = useCaseFormat()
  const verified = result.outcome === 'VERIFIED'
  const notes = verified ? result.notes : result.findings

  return (
    <section
      className="paper border-border-subtle rounded-2xl border p-5 shadow-none md:p-6"
      aria-labelledby="result-title"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3.5">
          <span
            aria-hidden="true"
            className={cn(
              'grid size-11 shrink-0 place-items-center rounded-xl',
              verified ? 'bg-success-soft text-success' : 'bg-sunken text-fg'
            )}
          >
            {verified ? <ShieldCheck size={22} /> : <ShieldAlert size={22} />}
          </span>
          <div className="min-w-0">
            <h2
              id="result-title"
              className="text-fg-strong scroll-mt-24 font-sans text-xl leading-tight font-semibold"
            >
              {t('result.title')}
            </h2>
            <p className="text-fg-muted mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              <span className="inline-flex items-center gap-1.5">
                <UserRound size={14} aria-hidden="true" />
                <span className="text-fg font-medium">{expert.name}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CalendarClock size={14} aria-hidden="true" />
                {t('result.deliveredAt', { date: f.at(result.deliveredAt) })}
              </span>
            </p>
          </div>
        </div>
        <StatusBadge
          status={{
            label: t(`result.${result.outcome}`),
            tone: REVIEW_RESULT[result.outcome].tone,
          }}
          showIndicator={false}
          className="rounded-full px-3 py-1 text-sm font-semibold"
        />
      </div>

      {result.outcome === 'VERIFIED' && result.verifiedVersion && (
        <div className="bg-sunken rounded-surface mt-6 flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm">
          <Lock size={15} aria-hidden="true" className="text-fg-strong" />
          <span className="text-fg-strong font-semibold">
            {t('result.verifiedVersion')}
          </span>
          <span className="num text-fg-strong">{result.verifiedVersion}</span>
          <HelpTip label={t('result.verifiedVersion')}>
            {t('result.immutable', { id: caseId })}
          </HelpTip>
        </div>
      )}

      <div className="border-border-subtle mt-5 grid gap-5 border-t pt-5">
        <div className="space-y-6">
          {result.outcome === 'VERIFIED' ? (
            // Same plain heading + text as the other sections; the header badge already says verified
            <div>
              <h3 className="text-fg-strong text-sm font-semibold">
                {t('result.conclusion')}
              </h3>
              <p className="text-fg-strong mt-2 text-base leading-relaxed wrap-break-word whitespace-pre-wrap">
                {result.conclusion}
              </p>
            </div>
          ) : (
            <>
              <div>
                <h3 className="text-fg-strong text-sm font-semibold">
                  {t('result.summary')}
                </h3>
                <p className="text-fg-strong mt-2 text-base leading-relaxed wrap-break-word whitespace-pre-wrap">
                  {result.summary}
                </p>
              </div>
              <div>
                <h3 className="text-fg-strong text-sm font-semibold">
                  {t('result.rationale')}
                </h3>
                <p className="text-fg mt-2 text-sm leading-relaxed wrap-break-word whitespace-pre-wrap">
                  {result.rationale}
                </p>
              </div>
            </>
          )}
        </div>
        {notes.length > 0 && (
          <div className="space-y-4">
            <h3 className="text-fg-strong text-sm font-semibold">
              {t(
                result.outcome === 'VERIFIED'
                  ? 'result.notes'
                  : 'result.findings'
              )}
            </h3>
            {/* A delivered citation is one sentence with no separate note: only its number goes in the
                upper-case label, the sentence itself reads as body text */}
            {notes.map((n, i) => (
              <MarginNote
                key={`${i}-${n.ref}`}
                kind="cite"
                label={n.note ? `[${i + 1}] ${n.ref}` : `[${i + 1}]`}
              >
                {n.note || n.ref}
              </MarginNote>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}
