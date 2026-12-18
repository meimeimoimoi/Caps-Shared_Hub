import { LockKeyhole } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/actions/button'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { useFormatters } from '@/hooks/useFormatters'
import type { ReviewPreview } from '../api/reviewPreviewApi'
import { useCompetencyLabel, useEligibilityLabel } from '../hooks/useLabels'

export function ReviewPreviewPanel({
  preview,
  pending,
  onClaim,
}: {
  preview: ReviewPreview
  pending: boolean
  onClaim: () => void
}) {
  const { t } = useTranslation('admin')
  const format = useFormatters()
  const eligibilityLabel = useEligibilityLabel()
  const competencyLabel = useCompetencyLabel()

  return (
    <section className="paper rounded-xl border border-border p-5 sm:p-6" aria-labelledby="review-preview-title">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 id="review-preview-title" className="text-h1">{t('reviewPreview.title')}</h1>
            <HelpTip label={t('reviewPreview.title')}><p>{t('reviewPreview.help')}</p></HelpTip>
          </div>
          <p className="mt-1 font-mono text-sm text-fg-muted">#{preview.id.slice(0, 8).toUpperCase()}</p>
        </div>
        {preview.canClaim && <Button disabled={pending} onClick={onClaim}>{t('claim.take')}</Button>}
      </div>
      <dl className="mt-5 grid gap-3 text-sm sm:grid-cols-2">
        {preview.submittedAt && (
          <div>
            <dt className="text-fg-muted">{t('reviewPreview.submittedAt')}</dt>
            <dd className="mt-1 font-medium">{format.timestamp(preview.submittedAt, 'Asia/Ho_Chi_Minh')}</dd>
          </div>
        )}
        {preview.experienceBand && (
          <div>
            <dt className="text-fg-muted">{t('reviewPreview.experience')}</dt>
            <dd className="mt-1 font-medium">{t(`reviewPreview.experienceBands.${preview.experienceBand}`)}</dd>
          </div>
        )}
        {preview.serviceName && (
          <div>
            <dt className="text-fg-muted">{t('reviewPreview.service')}</dt>
            <dd className="mt-1 font-medium">{preview.serviceName}</dd>
          </div>
        )}
      </dl>
      {preview.groups && preview.groups.length > 0 && (
        <>
          <h2 className="mt-5 font-semibold">{t('reviewPreview.evidence')}</h2>
          <ul className="mt-2 divide-y divide-border border-y border-border">
            {preview.groups.map((group) => (
              <li key={group.code} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
                <span>{group.hasDescription == null ? eligibilityLabel(group.code) : competencyLabel.shortName(group.code)}</span>
                <span className="text-fg-muted">
                  {t('reviewPreview.fileCount', { count: group.fileCount })}
                  {group.hasDescription && ` · ${t('reviewPreview.hasDescription')}`}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="mt-5 flex items-center gap-2 text-sm text-fg-muted" role="status">
        <LockKeyhole size={16} aria-hidden="true" />
        {t(preview.heldByOther ? 'reviewPreview.heldByOther' : preview.canClaim ? 'reviewPreview.filesLocked' : 'reviewPreview.notAvailable')}
      </div>
    </section>
  )
}
