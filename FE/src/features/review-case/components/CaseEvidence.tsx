import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { ApiError } from '@/lib/api-client'
import { cn } from '@/lib/utils'
import { getCaseEvidence, type AttachmentScope } from '../api/reviewCaseApi'
import { reviewCaseKeys } from '../hooks/useReviewCases'
import { caseText, useCaseFormat } from '../ui'
import { FixRequestList } from './FixRequestList'
import { RevisedContentView } from './RevisedContentView'

const summaryClass =
  'text-fg-strong focus-visible:outline-accent min-h-11 cursor-pointer font-semibold focus-visible:outline-2'

/**
 * What a dispute is decided on: the client's original, the first delivery and the fixed delivery, each locked when
 * sent and compared with the one before it. An admin also sees every step and who opened which file.
 */
export function CaseEvidence({
  caseId,
  scope = 'party',
}: {
  caseId: string
  scope?: AttachmentScope
}) {
  const { t } = useTranslation('reviewCase')
  const f = useCaseFormat()
  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: reviewCaseKeys.evidence(caseId, scope),
    queryFn: ({ signal }) => getCaseEvidence(caseId, scope, signal),
  })
  // The expert's access to the files ended 7 days after the case closed: nothing to show, not a failure
  if (error instanceof ApiError && error.status === 404) return null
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
          <ol className="divide-border-subtle border-border-subtle divide-y rounded-lg border">
            {data.versions.map((v, i) => {
              const before = data.versions[i - 1]
              return (
                <li key={v.kind} className="space-y-3 p-4">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <h3 className="text-fg-strong font-semibold">
                      {t(`evidence.kind.${v.kind}`)}
                    </h3>
                    <time dateTime={v.createdAt} className="text-fg-muted num">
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
                    <div className="space-y-1">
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
                    <details>
                      <summary className={summaryClass}>
                        {t('evidence.compare', {
                          before: t(`evidence.kind.${before.kind}`),
                        })}
                      </summary>
                      <RevisedContentView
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
          {data.steps.length > 0 && (
            <details className="border-border-subtle border-t pt-3">
              <summary className={summaryClass}>{t('evidence.steps')}</summary>
              <ol className="mt-2 space-y-2">
                {data.steps.map((s, i) => (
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
                ))}
              </ol>
            </details>
          )}
          {scope === 'admin' && (
            <details className="border-border-subtle border-t pt-3">
              <summary className={summaryClass}>
                {t('evidence.fileOpens', { count: data.fileOpens.length })}
              </summary>
              {data.fileOpens.length === 0 ? (
                <p className="text-fg mt-2">{t('evidence.noFileOpens')}</p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {data.fileOpens.map((o, i) => (
                    <li key={i} className="flex flex-wrap gap-x-3">
                      <time
                        dateTime={o.openedAt}
                        className="text-fg-muted num"
                      >
                        {f.at(o.openedAt)}
                      </time>
                      <span className="text-fg-strong break-all">
                        {t(`evidence.actor.${o.role}`)} · {o.fileName}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </details>
          )}
        </>
      )}
    </section>
  )
}
