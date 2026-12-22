import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { StatusBadge } from '@/components/ui/display/status-badge'
import type { Tone } from '@/lib/constants'
import { askOutcomeReview, getMyOutcomeReview } from '../api/reviewCaseApi'
import { reviewCaseKeys } from '../hooks/useReviewCases'
import type { OutcomeReviewDto, OutcomeReviewStatus } from '../types'
import { useCaseFormat } from '../ui'
import { TextAction } from './CompensationClaim'

export const outcomeTone: Record<OutcomeReviewStatus, Tone> = {
  OPEN: 'warning',
  KEPT: 'neutral',
  CHANGED: 'accent',
}

/** Who asked, why, and what an admin decided: the same for both parties and the admin. */
export function OutcomeReviewDetails({ review }: { review: OutcomeReviewDto }) {
  const { t } = useTranslation('reviewCase')
  const f = useCaseFormat()
  const rows: [string, ReactNode][] = [
    [t('outcome.by'), t(review.byClient ? 'outcome.client' : 'outcome.expert')],
    [t('outcome.requestedAt'), f.at(review.requestedAt)],
    [t('outcome.reason'), review.reason],
    review.decidedAt
      ? [t('outcome.decidedAt'), f.at(review.decidedAt)]
      : [t('outcome.decideBy'), f.at(review.decideBy)],
  ]
  if (review.decisionNote)
    rows.push([t('outcome.decisionNote'), review.decisionNote])
  return (
    <dl className="divide-border-subtle divide-y">
      {rows.map(([label, value]) => (
        <div
          key={label}
          className="grid gap-1 py-3 sm:grid-cols-[190px_minmax(0,1fr)] sm:gap-5"
        >
          <dt className="text-fg-muted">{label}</dt>
          <dd className="text-fg-strong num break-words whitespace-pre-wrap">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  )
}

/**
 * On a case the system ended by a deadline: the party who lost by it asks an admin to look again, and both parties
 * follow the request. Shows nothing when the viewer may not ask and nobody did.
 */
export function OutcomeReview({ caseId }: { caseId: string }) {
  const { t } = useTranslation('reviewCase')
  const f = useCaseFormat()
  const [asking, setAsking] = useState(false)
  const { data, isError, refetch } = useQuery({
    queryKey: reviewCaseKeys.outcome(caseId, 'party'),
    queryFn: ({ signal }) => getMyOutcomeReview(caseId, signal),
    // The other party may ask, or the admin decide, while the page is open
    refetchInterval: 60_000,
  })
  if (isError && !data)
    return (
      <section role="alert" className="paper space-y-3 p-5 text-sm">
        <p className="text-danger">{t('outcome.loadFailed')}</p>
        <button
          type="button"
          onClick={() => void refetch()}
          className="btn btn-secondary"
        >
          {t('retry')}
        </button>
      </section>
    )
  if (!data?.askUntil && !data?.review) return null
  const { askUntil, review } = data
  return (
    <section
      id="case-outcome-review"
      aria-labelledby="case-outcome-review-title"
      className="paper scroll-mt-24 space-y-4 p-5 text-sm md:p-6"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2
          id="case-outcome-review-title"
          className="text-fg-strong text-xl font-semibold"
        >
          {t('outcome.title')}
        </h2>
        <HelpTip label={t('outcome.title')}>{t('outcome.help')}</HelpTip>
        {review && (
          <StatusBadge
            className="ml-auto"
            showIndicator={false}
            status={{
              label: t(`outcome.status.${review.status}`),
              tone: outcomeTone[review.status],
            }}
          />
        )}
      </div>
      {review && <OutcomeReviewDetails review={review} />}
      {review?.status === 'OPEN' && (
        <p className="bg-info-soft text-info rounded-lg p-3">
          {t('outcome.moneyHeld')}
        </p>
      )}
      {askUntil && (
        <>
          <p className="text-fg">
            {t('outcome.askUntil', { at: f.at(askUntil) })}
          </p>
          {asking ? (
            <TextAction
              label={t('outcome.reasonLabel')}
              actions={[
                {
                  label: t('outcome.submit'),
                  run: (text) => askOutcomeReview(caseId, text),
                },
              ]}
            />
          ) : (
            <button
              type="button"
              onClick={() => setAsking(true)}
              className="btn btn-secondary"
            >
              {t('outcome.start')}
            </button>
          )}
        </>
      )}
    </section>
  )
}
