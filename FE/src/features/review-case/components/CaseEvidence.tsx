import { DisclosureCard } from '@/components/ui/layout/disclosure-card'
import {
  ChevronDown,
  Clock,
  Files,
  FileText,
  ListOrdered,
  FolderOpen,
} from 'lucide-react'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { ApiError } from '@/lib/api-client'
import { cn } from '@/lib/utils'
import { getCaseEvidence, type AttachmentScope } from '../api/reviewCaseApi'
import { reviewCaseKeys } from '../hooks/useReviewCases'
import type { CaseEvidenceDto } from '../types'
import { caseText, useCaseFormat } from '../ui'
import { FixRequestList } from './FixRequestList'
import { RevisedContentView } from './RevisedContentView'

const defaultSummaryClass =
  'text-fg-strong focus-visible:outline-accent min-h-11 cursor-pointer font-semibold focus-visible:outline-2'

const activityList =
  'border-border-subtle divide-border-subtle mt-2 divide-y rounded-xl border'

function EvidenceActivity({
  step,
  title,
  actor,
  at,
  note,
}: {
  step?: number
  title: string
  actor: CaseEvidenceDto['steps'][number]['actor']
  at: string
  note?: string
}) {
  const { t } = useTranslation('reviewCase')
  const f = useCaseFormat()
  return (
    <li className="flex items-start gap-3 p-3 md:p-4">
      <span
        aria-hidden
        className={cn('grid size-9 shrink-0 place-items-center rounded-lg text-sm font-semibold',
          step ? 'bg-accent-soft text-accent-text' : 'bg-sunken text-fg-muted')}
      >
        {step ?? <FileText size={18} />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex min-h-9 flex-wrap items-center gap-x-4 gap-y-2">
          <span className="text-fg-strong mr-auto min-w-0 leading-6 font-semibold [overflow-wrap:anywhere]">
            {title}
          </span>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <span
              className={cn(
                'rounded-md px-2 py-0.5 font-medium',
                actor === 'CLIENT'
                  ? 'bg-info-soft text-info'
                  : actor === 'EXPERT'
                    ? 'bg-success-soft text-success'
                    : step ? 'bg-accent-soft text-accent-text' : 'bg-sunken text-fg'
              )}
            >
              {t(`evidence.actor.${actor}`)}
            </span>
            <time
              dateTime={at}
              className="text-fg-muted num inline-flex items-center gap-1.5"
            >
              <Clock size={15} aria-hidden />
              {f.at(at)}
            </time>
          </div>
        </div>
        {note && (
          <p className="text-fg mt-1 leading-7 [overflow-wrap:anywhere] whitespace-pre-wrap">
            {note}
          </p>
        )}
      </div>
    </li>
  )
}

/**
 * What a dispute is decided on: the client's original, the first delivery and the fixed delivery, each locked when
 * sent and compared with the one before it. An admin also sees every step and who opened which file.
 */
export function CaseEvidence({
  caseId,
  scope = 'party',
  section = 'all',
}: {
  caseId: string
  scope?: AttachmentScope
  section?: 'all' | 'fileOpens' | 'versionsAndSteps'
}) {
  const { t } = useTranslation('reviewCase')
  const admin = scope === 'admin'
  const statuses: Record<string, string> = t('evidence.status', {
    returnObjects: true,
  })
  const disclosureClass = admin
    ? 'motion-details'
    : 'border-border-subtle border-t pt-3'
  const summaryClass = admin
    ? 'rounded-control -mx-3 flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-3 font-semibold text-fg-strong no-underline! motion-safe:transition-colors outline-none! focus-visible:bg-accent focus-visible:text-on-accent focus-visible:[&>svg]:text-on-accent [&::-webkit-details-marker]:hidden'
    : defaultSummaryClass
  const chevron = admin && (
    <ChevronDown
      size={17}
      aria-hidden
      className="text-accent-text motion-chevron shrink-0 [details[open]>summary>&]:rotate-180"
    />
  )
  const f = useCaseFormat()
  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: reviewCaseKeys.evidence(caseId, scope),
    queryFn: ({ signal }) => getCaseEvidence(caseId, scope, signal),
  })
  // The expert's access to the files ended 7 days after the case closed: nothing to show, not a failure
  if (error instanceof ApiError && error.status === 404) return null
  const fileOpens = admin && data ? (
    <DisclosureCard
      neutral
      title={t('evidence.fileOpens')}
      count={data.fileOpens.length}
      icon={FolderOpen}
    >
      {data.fileOpens.length === 0 ? (
        <EmptyState appearance="default" title={t('evidence.noFileOpens')} />
      ) : (
        <ul className={activityList}>
          {data.fileOpens.map((o, i) => (
            <EvidenceActivity
              key={i}
              title={o.fileName}
              actor={o.role}
              at={o.openedAt}
            />
          ))}
        </ul>
      )}
    </DisclosureCard>
  ) : null
  if (section === 'fileOpens') return fileOpens

  const versions = (
    <div className="space-y-4 [overflow-wrap:anywhere]">
      {isPending && <p role="status">{t('evidence.loading')}</p>}
      {isError && (
        <div role="alert" className="space-y-3">
          <p className="text-danger">{t('evidence.failed')}</p>
          <button
            type="button"
            onClick={() => void refetch()}
            className="btn btn-secondary"
          >
            {t('retry')}
          </button>
        </div>
      )}
      {data && (
        <>
          <ol
            className={
              admin
                ? 'grid gap-4'
                : 'divide-border-subtle border-border-subtle divide-y rounded-lg border'
            }
          >
            {data.versions.map((v, i) => {
              const before = data.versions[i - 1]
              return (
                <li
                  key={v.kind}
                  className={
                    admin
                      ? 'border-border-subtle min-w-0 space-y-3 rounded-xl border p-4 md:p-5'
                      : 'space-y-3 p-4'
                  }
                >
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <h3
                      className={cn(
                        'text-fg-strong font-semibold',
                        admin && 'mr-auto text-[1rem]'
                      )}
                    >
                      {t(`evidence.kind.${v.kind}`)}
                    </h3>
                    <time
                      dateTime={v.createdAt}
                      className={cn(
                        'text-fg-muted num',
                        admin && 'text-sm whitespace-nowrap'
                      )}
                    >
                      {f.at(v.createdAt)}
                    </time>
                    {v.hashMatches != null && (
                      <span
                        className={cn(
                          'rounded-md px-2 py-1 text-xs font-semibold',
                          v.hashMatches
                            ? 'bg-success-soft text-success'
                            : 'bg-danger-soft text-danger'
                        )}
                      >
                        {t(
                          v.hashMatches
                            ? 'evidence.hashMatches'
                            : 'evidence.hashDiffers'
                        )}
                      </span>
                    )}
                  </div>
                  {v.fileName && (
                    <p className="text-fg break-all">{v.fileName}</p>
                  )}
                  {v.result && (
                    <div
                      className={
                        admin
                          ? 'border-border-subtle space-y-2 border-t pt-3'
                          : 'space-y-1'
                      }
                    >
                      <p className="text-fg-strong font-medium">
                        {t(`result.${v.result}`)}
                      </p>
                      <p className="text-fg break-words whitespace-pre-wrap">
                        {v.summary}
                      </p>
                      {v.cannotVerifyReason && (
                        <p className="text-fg break-words whitespace-pre-wrap">
                          {v.cannotVerifyReason}
                        </p>
                      )}
                      {v.citations.length > 0 && (
                        <ul className="text-fg list-disc pl-5">
                          {v.citations.map((c, at) => (
                            <li key={at} className="break-words">
                              {c}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                  {before?.content && v.content && (
                    <details className={admin ? disclosureClass : undefined}>
                      <summary className={summaryClass}>
                        {t('evidence.compare', {
                          before: t(`evidence.kind.${before.kind}`),
                        })}
                        {chevron}
                      </summary>
                      <RevisedContentView
                        evidence={admin}
                        source={before.content}
                        revised={v.content}
                      />
                    </details>
                  )}
                </li>
              )
            })}
          </ol>
          {data.fix && (
            <div className="space-y-3">
              <h3 className="text-fg-strong text-base font-semibold">
                {t('fix.listTitle')}
              </h3>
              <FixRequestList fix={data.fix} />
            </div>
          )}
        </>
      )}
    </div>
  )
  const steps = data && data.steps.length > 0 && (
    <ol className={admin ? activityList : 'mt-2 space-y-2'}>
      {data.steps.map((s, i) =>
        admin ? (
          <EvidenceActivity
            key={i}
            step={i + 1}
            title={statuses[s.toStatus] ?? s.toStatus}
            actor={s.actor}
            at={s.at}
            note={
              s.note
                ? (caseText(`dialogs.report.issues.${s.note}`) ?? s.note)
                : undefined
            }
          />
        ) : (
          <li key={i} className="flex flex-wrap gap-x-3">
            <time dateTime={s.at} className="text-fg-muted num">
              {f.at(s.at)}
            </time>
            <span className="text-fg-strong">
              {t(`evidence.actor.${s.actor}`)} ·{' '}
              {caseText(`evidence.status.${s.toStatus}`) ?? s.toStatus}
            </span>
            {s.note && (
              <span className="text-fg break-words">
                {caseText(`dialogs.report.issues.${s.note}`) ?? s.note}
              </span>
            )}
          </li>
        )
      )}
    </ol>
  )

  if (!admin)
    return (
      <section
        aria-labelledby="case-evidence-title"
        className="paper space-y-4 p-5 text-sm md:p-6"
      >
        <div className="flex items-center gap-2">
          <h2
            id="case-evidence-title"
            className="text-fg-strong text-xl font-semibold"
          >
            {t('evidence.title')}
          </h2>
          <HelpTip label={t('evidence.title')}>{t('evidence.help')}</HelpTip>
        </div>
        {versions}
        {steps && (
          <details className={disclosureClass}>
            <summary className={summaryClass}>{t('evidence.steps')}</summary>
            {steps}
          </details>
        )}
      </section>
    )

  return (
    <>
      <DisclosureCard
        title={t('evidence.title')}
        icon={Files}
        help={t('evidence.help')}
        expanded
      >
        {versions}
      </DisclosureCard>
      {steps && (
        <DisclosureCard title={t('evidence.steps')} icon={ListOrdered}>
          {steps}
        </DisclosureCard>
      )}
      {section === 'all' && fileOpens}
    </>
  )
}
