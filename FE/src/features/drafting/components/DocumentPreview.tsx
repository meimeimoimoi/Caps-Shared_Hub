import { useTranslation } from 'react-i18next'
import { FileText, Scale } from 'lucide-react'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { useDraftPresentation } from '@/features/drafting/hooks/useDraftPresentation'

import type { DraftVersion, SchemaField } from '../types'

// Emphasize references and figures without changing or interpreting generated text.
function highlightContent(content: string) {
  const pattern =
    /((?:Điều|Khoản|khoản|Điểm|điểm)\s+\d+[a-zđ]?|\d+(?:[.,]\d+)*\s*(?:%|VNĐ|VND|đồng)\b|\d+(?:[.,]\d+)*\s*%)/g
  return content.split(pattern).map((part, index) =>
    index % 2 === 1 ? (
      <mark
        key={index}
        className="bg-sunken text-fg-strong rounded box-decoration-clone px-1 py-0.5 font-semibold whitespace-nowrap"
      >
        {part}
      </mark>
    ) : (
      part
    )
  )
}

export function DocumentPreview({
  draft,
  fields,
  onCitation,
}: {
  draft: DraftVersion
  fields: SchemaField[]
  onCitation: (id: string) => void
}) {
  const display = useDraftPresentation()

  const { t } = useTranslation('drafting')

  return (
    <article
      className="bg-paper text-fg selection:bg-sunken selection:text-fg-strong [&_:focus-visible]:!outline-fg-muted [&_:focus-visible]:!ring-fg-muted min-w-0 px-1 py-2 font-sans sm:px-3 sm:py-4 lg:px-5"
      aria-label={t('documentLabel', {
        version: display.number(draft.version),
      })}
    >
      <div className="mx-auto max-w-[68ch]">
        <header className="border-border mb-8 flex flex-wrap items-center justify-between gap-4 border-b pb-6">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="text-fg-strong text-2xl leading-tight font-semibold break-words sm:text-3xl">
              {draft.title}
            </h2>
            <HelpTip label={t('draftContent')}>{t('disclaimer')}</HelpTip>
          </div>
          <span className="bg-sunken text-fg-muted rounded-md px-3 py-1.5 text-xs font-medium tabular-nums">
            {t('draftVersion', { version: display.number(draft.version) })}
          </span>
        </header>
        <div className="space-y-9">
          {draft.sections.map((section) => {
            // AI keys its output by field id; show the template's label instead
            const field = fields.find((f) => f.id === section.title)
            const known =
              section.title === 'noi_dung_giai_trinh' ||
              section.title === 'can_cu_phap_ly'
            // A raw key that is not a template field is AI-invented data the user never entered
            if (!field && !known && /^[a-z0-9_]+$/.test(section.title))
              return null
            return (
              <section id={`draft-section-${section.id}`} key={section.id}>
                <h3 className="text-fg-strong mb-4 flex items-center gap-3 text-lg leading-7 font-semibold sm:text-xl">
                  <span
                    className="bg-sunken text-fg-muted inline-flex size-9 shrink-0 items-center justify-center rounded-lg"
                    aria-hidden="true"
                  >
                    {section.title === 'can_cu_phap_ly' ? (
                      <Scale size={18} />
                    ) : (
                      <FileText size={18} />
                    )}
                  </span>
                  {field?.label ??
                    (section.title === 'noi_dung_giai_trinh'
                      ? t('draftSection_noi_dung_giai_trinh')
                      : section.title === 'can_cu_phap_ly'
                        ? t('draftSection_can_cu_phap_ly')
                        : section.title)}
                </h3>
                <p className="text-fg text-base leading-8 [text-wrap:pretty] break-words whitespace-pre-wrap sm:text-lg sm:leading-9">
                  {field?.type === 'money' && /^\d+$/.test(section.content)
                    ? display.number(BigInt(section.content))
                    : highlightContent(section.content)}
                </p>
                {section.citationIds.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {section.citationIds.map((citationId) => (
                      <button
                        key={citationId}
                        onClick={() => onCitation(citationId)}
                        className="rounded-control border-border text-caption text-fg-strong hover:bg-sunken focus-visible:outline-fg-muted min-h-11 border px-3"
                      >
                        {t('sourceNumber', {
                          number: display.number(
                            draft.citations.findIndex(
                              (citation) => citation.id === citationId
                            ) + 1
                          ),
                        })}
                      </button>
                    ))}
                  </div>
                )}
              </section>
            )
          })}
        </div>
        <footer className="border-border text-fg-muted mt-10 flex flex-wrap items-start justify-between gap-3 border-t pt-4 text-xs leading-5">
          <time dateTime={draft.generatedAt} className="tabular-nums">
            {display.timestamp(draft.generatedAt)}
          </time>
        </footer>
      </div>
    </article>
  )
}
