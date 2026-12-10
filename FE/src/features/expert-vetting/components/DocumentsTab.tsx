import { useTranslation } from 'react-i18next'
import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { MarginNote } from '@/components/ui/display/margin-note'
import { cn } from '@/lib/utils'
import type { ApplicationDocument, Submission } from '../types'
import { documentKey, documentsBySubmission, formatDate } from '../utils/applications'
import { EvidenceList } from './EvidenceList'
import { DocumentPreview } from './DocumentPreview'
import { useCompetencyLabel, useEligibilityLabel } from '../hooks/useLabels'

interface DocumentsTabProps {
  compact?: boolean
  documents: ApplicationDocument[]
  /** Document to show first, e.g. after the CV link on the profile tab */
  initialCode?: string
  reviewedFlags?: string[]
  onToggleReviewed?: (flagId: string) => void
  onOpenFile: (evidenceId: string) => void
  /** Fetches an uploaded file for the in-page preview */
  loadFile: (evidenceId: string) => Promise<Blob | null | undefined>
  /** Submissions of the application; with more than one, files are grouped by the submission that sent them */
  submissions?: Submission[]
}

export function DocumentsTab({
  documents,
  initialCode,
  reviewedFlags = [],
  onToggleReviewed,
  onOpenFile,
  loadFile,
  submissions = [],
  compact = false,
}: DocumentsTabProps) {
  const { t } = useTranslation('admin')
  const criterionLabel = useEligibilityLabel()
  const competencyLabel = useCompetencyLabel()
  // Reviewer lists always retain submission context, including the first submission.
  const orderByCategory = (items: ApplicationDocument[]) => [...new Set(items.map((item) => item.code))].flatMap((code) => items.filter((item) => item.code === code))
  const groups = submissions.length > (compact ? 0 : 1)
    ? documentsBySubmission(documents, submissions).map((group) => compact ? { ...group, documents: orderByCategory(group.documents) } : group)
    : null
  if (groups) documents = groups.flatMap((g) => g.documents)
  else if (compact) documents = orderByCategory(documents)
  // Keep the existing initial-file preference for references opened from another tab.
  const [selected, setSelected] = useState(() => {
    const first =
      documents.find((d) =>
        d.pages.some((p) => p.notes.some((n) => n.flagId))
      ) ?? documents[0]
    return initialCode ?? (first && documentKey(first))
  })
  const index = documents.findIndex((d) => documentKey(d) === selected)
  const doc = documents[index]
  const selectFile = (key: string) => {
    setSelected(key)
    if (!compact) return
    const file = documents.find((item) => documentKey(item) === key)
    if (file?.sourceUrl && /^https?:\/\//i.test(file.sourceUrl)) window.open(file.sourceUrl, '_blank', 'noopener,noreferrer')
    else if (file?.evidenceId) onOpenFile(file.evidenceId)
  }
  const renderGroups = (items: ApplicationDocument[]) => {
    const categories = [...new Set(items.map((item) => item.code))]
    return categories.map((code) => {
      const files = items.filter((item) => item.code === code)
      const title = code === 'CV' ? t('detail.documents.cv') : code === 'SUPPLEMENT' ? t('detail.documents.supplement') : criterionLabel(code) !== code ? criterionLabel(code) : competencyLabel.name(code)
      return <section key={code} className="py-2 first:pt-0 last:pb-0">
        <div className="mb-1 flex items-center justify-between gap-3 px-2"><h4 className="!m-0 !font-sans !text-sm !font-semibold !text-accent-text">{title}</h4><span className="text-xs tabular-nums text-text-muted">{t('detail.documents.count', { count: files.length })}</span></div>
        <EvidenceList documents={files} selectedKey={selected} onSelect={selectFile} showGroup={false} emptyText="" compact />
      </section>
    })
  }

  return (
    <div className="space-y-4">
      {/* A long file list scrolls inside a fixed frame (about three rows) so the preview stays in view */}
      <div className={cn('border-border rounded-md border [&>ul]:rounded-none [&>ul]:border-0', compact ? '!rounded-lg !border-0 space-y-2' : groups ? 'max-h-[13rem] overflow-y-auto' : 'max-h-[10.5rem] overflow-y-auto')}>
        {compact && groups ? groups.map((g, groupIndex) => (
          <details key={g.number ?? 'pending'} open={groupIndex === 0 || undefined} className="motion-details border-b border-border-subtle last:border-b-0">
            <summary className="!m-0 !flex min-h-12 cursor-pointer list-none items-center gap-3 !rounded-lg !border-0 !bg-transparent !px-2 !py-3 !shadow-none !outline-none transition-colors duration-150 hover:!bg-surface-muted focus:!ring-0 focus-visible:!bg-surface-muted [&::-webkit-details-marker]:hidden">
              <span className="min-w-0 flex-1 text-sm font-semibold">{g.number == null ? t('detail.documents.afterLatest') : t('detail.documents.round', { number: g.number, date: formatDate(g.submittedAt!) })}</span>
              <span className="shrink-0 text-xs tabular-nums text-text-muted">{t('detail.documents.count', { count: g.documents.length })}</span>
              <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-text-muted" />
            </summary>
            <div className="pb-3">{renderGroups(g.documents)}</div>
          </details>
        )) : groups ? (
          groups.map((g) => (
            <section key={g.number ?? 'pending'} className="[&>ul]:rounded-none [&>ul]:border-0" aria-label={g.number == null ? t('detail.documents.afterLatest') : t('detail.documents.round', { number: g.number, date: formatDate(g.submittedAt!) })}>
              <h4 className="bg-surface-muted text-text-muted sticky top-0 z-10 flex items-center justify-between gap-2 px-3 py-1.5 text-xs font-medium">
                <span>{g.number == null ? t('detail.documents.afterLatest') : t('detail.documents.round', { number: g.number, date: formatDate(g.submittedAt!) })}</span>
                <span className="tabular-nums">{t('detail.documents.count', { count: g.documents.length })}</span>
              </h4>
              {compact ? <div className="py-3">{renderGroups(g.documents)}</div> : <EvidenceList documents={g.documents} selectedKey={selected} onSelect={setSelected} emptyText="" />}
            </section>
          ))
        ) : compact && documents.length > 0 ? renderGroups(documents) : (
          <EvidenceList
            documents={documents}
            selectedKey={selected}
            onSelect={setSelected}
            emptyText={t('detail.documents.empty')}
          />
        )}
      </div>
      {!compact && doc && index >= 0 && (doc.evidenceId || doc.sourceUrl) && (
        <DocumentPreview
          compact={compact}
          hideTitle={compact}
          key={selected}
          document={doc}
          index={index}
          total={documents.length}
          onPrevious={() => setSelected(documentKey(documents[index - 1]))}
          onNext={() => setSelected(documentKey(documents[index + 1]))}
          loadFile={loadFile}
          onOpenFile={onOpenFile}
        />
      )}

      {/* Keep structured page notes available alongside the original file preview. */}
      {doc?.pages.map((page, i) => {
        if (compact && page.notes.length === 0) return null
        const notesId = `notes-${doc.code}-${i}`
        return (
          <article key={i} className="paper p-5 md:p-6">
            <header className="mb-4 flex items-baseline justify-between gap-4">
              <h3 className="text-fg-strong font-semibold">{doc.name}</h3>
              <span className="text-fg-muted num shrink-0 text-sm">
                {t('detail.documents.pageOf', {
                  page: i + 1,
                  total: doc.pages.length,
                })}
              </span>
            </header>
            <div className="doc-row">
              <div
                aria-describedby={page.notes.length ? notesId : undefined}
                className="text-doc text-fg-strong"
              >
                {page.title && <p className="mb-3 font-bold">{page.title}</p>}
                {page.paragraphs.map((p, j) => (
                  <p key={j} className="mt-3 first:mt-0">
                    {p}
                  </p>
                ))}
              </div>
              {page.notes.length > 0 && (
                <aside id={notesId} className="space-y-4">
                  <p className="eyebrow">
                    {t('detail.documents.pageNote', { page: i + 1 })}
                  </p>
                  {page.notes.map((n, j) => {
                    const flagId = n.flagId
                    const reviewed = !!flagId && reviewedFlags.includes(flagId)
                    return (
                      <MarginNote
                        key={j}
                        kind={n.kind}
                        label={
                          reviewed ? t('detail.documents.aiReviewed') : n.label
                        }
                        action={
                          flagId && onToggleReviewed
                            ? {
                                label: reviewed
                                  ? t('detail.documents.unmark')
                                  : t('detail.documents.mark'),
                                onClick: () => onToggleReviewed(flagId),
                              }
                            : undefined
                        }
                      >
                        {n.text}
                      </MarginNote>
                    )
                  })}
                </aside>
              )}
            </div>
          </article>
        )
      })}
    </div>
  )
}
