import { useTranslation } from 'react-i18next'
import { ExternalLink, FileText, Quote } from 'lucide-react'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { Modal } from '@/components/ui/feedback/modal'
import type { Citation } from '../types'
import { safeSourceUrl } from '../utils/sourceUrl'

export function CitationDetails({
  citation,
  onClose,
}: {
  citation: Citation
  onClose: () => void
}) {
  const { t } = useTranslation('drafting')
  const link = safeSourceUrl(citation.url)
  const referenceParts = citation.excerpt.split(
    /((?:Điều|điều|Khoản|khoản|Điểm|điểm)\s+\d+[a-zđ]?|\d+[./]TNDN)/g
  )

  return (
    <Modal
      size="lg"
      title={t('sourceDetails')}
      titleAddon={
        <HelpTip label={t('sourceDetails')}>{t('sourceDetailsHelp')}</HelpTip>
      }
      closeLabel={t('closeSourceDetails')}
      bodyClassName="[&_:focus-visible]:!outline-fg-muted [&_:focus-visible]:!ring-fg-muted"
      onClose={onClose}
      footer={
        citation.available && link ? (
          <a
            className="border-border text-fg-strong hover:bg-sunken focus-visible:outline-fg-muted inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-medium focus-visible:outline-2"
            href={link}
            target="_blank"
            rel="noopener noreferrer"
          >
            {t('openSource')}
            <ExternalLink size={16} aria-hidden="true" />
          </a>
        ) : undefined
      }
    >
      <div className="mt-6 space-y-6">
        <section aria-label={t('sourceVersion')}>
          {citation.sourceVersion && (
            <div className="mb-3 flex items-center gap-2">
              <span className="bg-accent-soft text-accent-text inline-flex max-w-full items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold break-words">
                <FileText size={17} className="shrink-0" aria-hidden="true" />
                {citation.sourceVersion}
              </span>
              <HelpTip label={t('sourceVersion')}>
                {t('sourceVersionHelp')}
              </HelpTip>
            </div>
          )}
          <h3 className="text-fg-strong font-sans text-lg leading-8 font-semibold [text-wrap:pretty] break-words">
            {citation.sourceTitle}
          </h3>
        </section>
        {citation.synthetic && (
          <p className="bg-warning-soft text-warning rounded-lg p-4 text-sm leading-6">
            {t('syntheticDemonstrationSourceThisIsNotVerifiedLegalKnowledge')}
          </p>
        )}
        {(citation.knowledgeVersion || citation.applicability) && (
          <dl className="border-border grid gap-5 border-t pt-5 text-sm sm:grid-cols-2">
            {citation.knowledgeVersion && (
              <div>
                <dt className="text-fg-muted mb-2 flex items-center gap-2 font-medium">
                  {t('knowledgeVersion')}
                  <HelpTip label={t('knowledgeVersion')}>
                    {t('knowledgeVersionHelp')}
                  </HelpTip>
                </dt>
                <dd className="text-fg-strong leading-6 break-words">
                  {citation.knowledgeVersion}
                </dd>
              </div>
            )}
            {citation.applicability && (
              <div>
                <dt className="text-fg-muted mb-2 flex items-center gap-2 font-medium">
                  {t('applicability')}
                  <HelpTip label={t('applicability')}>
                    {t('sourceApplicabilityHelp')}
                  </HelpTip>
                </dt>
                <dd className="text-fg-strong leading-6 break-words">
                  {citation.applicability}
                </dd>
              </div>
            )}
          </dl>
        )}
        {citation.available ? (
          citation.excerpt && (
            <section className="border-border border-t pt-5">
              <h4 className="text-fg-strong mb-3 flex items-center gap-2 text-sm font-semibold">
                <Quote size={17} aria-hidden="true" />
                {t('sourceReferenceContent')}
                <HelpTip label={t('sourceReferenceContent')}>
                  {t('sourceReferenceHelp')}
                </HelpTip>
              </h4>
              <blockquote className="bg-sunken text-fg rounded-xl p-4 text-base leading-8 [text-wrap:pretty] break-words whitespace-pre-wrap sm:p-5">
                {referenceParts.map((part, index) =>
                  index % 2 === 1 ? (
                    <mark
                      key={index}
                      className="text-accent-text bg-accent-soft rounded px-1 py-0.5 font-semibold"
                    >
                      {part}
                    </mark>
                  ) : (
                    part
                  )
                )}
              </blockquote>
            </section>
          )
        ) : (
          <p
            role="alert"
            className="bg-danger-soft text-danger rounded-lg p-4 text-sm leading-6"
          >
            {t(
              'thisSourceIsUnavailableOrAccessIsRestrictedItsContentsCannotCurrentlyBeVerified'
            )}
          </p>
        )}
      </div>
    </Modal>
  )
}
