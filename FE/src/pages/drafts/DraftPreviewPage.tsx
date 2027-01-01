import {
  ChevronDown,
  FileText,
  Database,
  PencilLine,
  RotateCcw,
  History,
} from 'lucide-react'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { DraftUiError } from '@/features/drafting/utils/DraftUiError'
import { DraftRetentionNotice } from '@/features/drafting/components/DraftRetentionNotice'
import { useDraftPresentation } from '@/features/drafting/hooks/useDraftPresentation'
import { useTranslation } from 'react-i18next'
import { useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { draftApi, draftCapabilities } from '@/features/drafting/api/draftApi'
import {
  useDraftAction,
  useDraftHref,
  useDraftVersion,
  useTemplate,
  useWorkspace,
} from '@/features/drafting/hooks/useDrafting'
import {
  DraftHeading,
  DraftButton,
  DraftLink,
  DraftLoading,
  DraftError,
  Paper,
  ReadinessBadge,
} from '@/features/drafting/components/DraftUi'
import { SnapshotDetails } from '@/features/drafting/components/SnapshotDetails'
import { CitationDetails } from '@/features/drafting/components/CitationDetails'
import { DocumentPreview } from '@/features/drafting/components/DocumentPreview'
import { TemplateLayout } from '@/features/drafting/components/TemplateLayout'
import { ReadinessPanel } from '@/features/drafting/components/ReadinessPanel'
import { ExportDraftDialog } from '@/features/drafting/components/ExportDraftDialog'
import { ReviewHandoffSummary } from '@/features/drafting/components/ReviewHandoffSummary'
import { normalizeInput } from '@/features/drafting/utils/validation'
import type {
  Citation,
  DraftVersion,
  Snapshot,
  TemplateVersion,
  Workspace,
} from '@/features/drafting/types'

function Preview({
  draft,
  workspace,
  snapshot,
  template,
}: {
  draft: DraftVersion
  workspace: Workspace
  snapshot: Snapshot
  template: TemplateVersion
}) {
  const display = useDraftPresentation()

  const { t } = useTranslation('drafting')

  const [citation, setCitation] = useState<Citation | null>(null)
  const [showSnapshot, setShowSnapshot] = useState(false)
  const [params, setParams] = useSearchParams()
  const [showExport, setShowExport] = useState(Boolean(params.get('exportId')))
  const [showReview, setShowReview] = useState(false)
  // A template with a sample file opens on it, the way the published form looks
  const [view, setView] = useState<'layout' | 'content'>(
    template.hasFile ? 'layout' : 'content'
  )
  const regenerateKey = useRef(crypto.randomUUID())
  const href = useDraftHref()
  const navigate = useNavigate()
  const regenerate = useDraftAction((_: void, ctx) =>
    draftApi.generate(
      workspace.id,
      draft.snapshotId,
      regenerateKey.current,
      ctx
    )
  )
  const staleInput =
    JSON.stringify(normalizeInput(workspace.input, template.fields)) !==
    JSON.stringify(normalizeInput(snapshot.input, template.fields))
  const openCitation = (id: string) =>
    setCitation(draft.citations.find((value) => value.id === id) ?? null)
  const assessed = draft.assessment.status === 'COMPLETED'
  const draftFields = template.draftFields ?? template.fields
  const isFormOnly = template.draftFields &&
    !draftFields.some((field) => field.fillMode === 'ai_narrative')
  const generatedFields = new Set(draftFields
    .filter((field) => field.fillMode && field.fillMode !== 'user_input')
    .map((field) => field.id))
  const layoutInput = {
    ...Object.fromEntries(Object.entries(snapshot.input).filter(([id]) => !generatedFields.has(id))),
    ...Object.fromEntries(draft.sections
      .filter((section) => generatedFields.has(section.title))
      .map((section) => [section.title, section.content])),
  }
  return (
    <>
      <DraftHeading
        title={draft.title}
        description={t('previewMetadata', {
          draft: display.number(draft.version),
          snapshot: display.number(snapshot.version),
          template: display.number(template.version),
          time: display.timestamp(draft.generatedAt),
        })}
        step={4}
      >
        <ReadinessBadge assessment={draft.assessment} />
        {template.guidanceUrl && (
          <a
            href={template.guidanceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-accent-text text-sm font-medium underline"
          >
            {t('viewTemplateGuidance')}
          </a>
        )}
      </DraftHeading>
      {staleInput && (
        <p
          role="status"
          className="rounded-control border-warning/30 bg-warning-soft text-warning mb-6 border p-4 text-sm"
        >
          {t(
            'workingInputDiffersFromTheSnapshotOfThisVersionThisDraftStillShowsItsOriginalConfirmedInput'
          )}
        </p>
      )}
      <div className="grid items-stretch gap-6 xl:h-[calc(90vh+12rem)] xl:grid-cols-[minmax(0,1fr)_360px]">
        <Paper className="flex min-h-0 min-w-0 flex-col gap-5">
          {import.meta.env.DEV && import.meta.env.VITE_D03_ERASURE === 'true' && (
            <DraftRetentionNotice id={workspace.id} />
          )}
          {template.hasFile && (
            <div
              role="group"
              aria-label={t('draftView')}
              className="border-border bg-sunken inline-flex max-w-full flex-wrap gap-1 self-start rounded-xl border p-1"
            >
              {(
                [
                  ['layout', t('templateLayout')],
                  ['content', t('draftContent')],
                ] as const
              ).map(([value, label]) => (
                <DraftButton
                  key={value}
                  className={
                    view === value
                      ? 'shadow-sm'
                      : '!border-transparent !shadow-none'
                  }
                  secondary={view !== value}
                  aria-pressed={view === value}
                  onClick={() => setView(value)}
                >
                  {label}
                </DraftButton>
              ))}
            </div>
          )}
          {template.hasFile && view === 'layout' ? (
            // The confirmed input this draft was made from, in the form's own layout
            <TemplateLayout
              template={{ ...template, fields: draftFields }}
              input={layoutInput}
              scroll
              embedded
            />
          ) : (
            <div className="relative min-h-[75vh] flex-1 xl:min-h-0 print:min-h-0">
              <div
                role="region"
                aria-label={t('draftContent')}
                tabIndex={0}
                className="focus-visible:ring-border absolute inset-0 overflow-auto overscroll-auto focus-visible:ring-1 focus-visible:outline-none focus-visible:ring-inset print:static print:overflow-visible"
              >
                <DocumentPreview
                  draft={draft}
                  fields={draftFields}
                  onCitation={openCitation}
                />
              </div>
            </div>
          )}
        </Paper>
        <aside className="flex min-h-0 min-w-0 flex-col gap-5">
          <Paper className="min-h-0 !p-5 xl:h-full xl:overflow-y-auto xl:overscroll-auto">
            <h2 className="text-h2">{t('previewActions')}</h2>
            <details className="group border-border mt-4 border-b pb-3">
              <summary className="text-fg-strong hover:bg-sunken focus-visible:bg-sunken flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-2 py-3 text-sm font-medium focus-visible:!outline-none [&::-webkit-details-marker]:hidden">
                <Database
                  size={16}
                  className="text-fg-muted shrink-0"
                  aria-hidden="true"
                />
                {t('draftDataAndSources')}
                <span className="bg-sunken text-fg-muted rounded-md px-2 py-0.5 text-xs tabular-nums">
                  {t('draftSourceCount', { count: draft.citations.length })}
                </span>
                <ChevronDown
                  size={16}
                  aria-hidden="true"
                  className="ml-auto shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none"
                />
              </summary>
              <div className="mt-3 max-h-72 overflow-auto overscroll-auto pr-1">
                <div className="border-border space-y-2 border-b pb-3">
                  <div className="flex items-center gap-2 px-2 text-sm">
                    <FileText
                      size={16}
                      className="text-fg-muted shrink-0"
                      aria-hidden="true"
                    />
                    <span className="text-fg-muted">{t('template')}</span>
                    <span className="text-fg-strong min-w-0 font-medium break-words">
                      {template.title}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 px-2">
                    <button
                      type="button"
                      className="text-accent-text action-hover focus-visible:bg-accent-soft min-h-11 rounded-md px-2 text-sm font-medium focus-visible:!outline-none"
                      onClick={() => setShowSnapshot(true)}
                    >
                      {t('viewDraftInput')}
                    </button>
                    <HelpTip label={t('viewDraftInput')}>
                      {t('draftInputHelp')}
                    </HelpTip>
                  </div>
                </div>
                {(!isFormOnly || draft.citations.length > 0) && (
                  <h3 className="mt-4 text-sm font-semibold">{t('sources')}</h3>
                )}
                {draft.citations.length ? (
                  <ol className="mt-2 space-y-2">
                    {draft.citations.map((source, index) => (
                      <li key={source.id}>
                        <button
                          className="rounded-control border-border hover:bg-sunken min-h-11 w-full border p-3 text-left text-sm"
                          onClick={() => setCitation(source)}
                        >
                          <span className="text-accent-text">
                            [{index + 1}]
                          </span>{' '}
                          {source.sourceTitle}
                          <span className="text-caption text-fg-muted mt-1 block">
                            {source.sourceVersion}
                            {source.synthetic ? ' · ' + t('synthetic') : ''}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ol>
                ) : !isFormOnly ? (
                  <p className="text-danger mt-2 text-sm">
                    {t('noGroundedSourceReferencesAreAvailable')}
                  </p>
                ) : null}
              </div>
            </details>
            <div className="mt-5 space-y-3">
              <DraftButton
                className="w-full"
                disabled={!assessed || !draft.actions.review.allowed}
                onClick={() => setShowReview(true)}
              >
                {t('requestExpertReview')}
              </DraftButton>
              {!draft.actions.review.allowed && (
                <p className="text-caption text-fg-muted">
                  {display.demoCopy(draft.actions.review.reason)}
                </p>
              )}
              <DraftButton
                secondary
                className="w-full"
                disabled={!assessed || !draft.actions.export.allowed}
                onClick={() => setShowExport(true)}
              >
                {t('exportDraft')}
              </DraftButton>
              {!draft.actions.export.allowed && (
                <p className="text-caption text-fg-muted">
                  {display.demoCopy(draft.actions.export.reason)}
                </p>
              )}
              {!draftCapabilities.export && (
                <p className="text-caption text-fg-muted">
                  {t('exportFormatsAndChargingPolicyAreNotConnected')}
                </p>
              )}
              <details className="group border-border border-t pt-2">
                <summary className="hover:bg-sunken focus-visible:bg-accent-soft flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-2 py-3 text-sm font-medium focus-visible:!outline-none [&::-webkit-details-marker]:hidden">
                  <PencilLine
                    size={16}
                    className="text-fg-muted"
                    aria-hidden="true"
                  />
                  {t('draftEditingAndHistory')}
                  <ChevronDown
                    size={16}
                    aria-hidden="true"
                    className="text-fg-muted ml-auto transition-transform group-open:rotate-180 motion-reduce:transition-none"
                  />
                </summary>
                <div className="space-y-1 pt-2">
                  <div className="flex items-center gap-1">
                    <DraftLink
                      to={`/drafts/${workspace.id}/input?fromVersion=${draft.id}`}
                      className="!text-fg-strong hover:bg-sunken focus-visible:bg-accent-soft flex-1 rounded-lg px-3 hover:!no-underline focus-visible:!outline-none"
                    >
                      <PencilLine
                        size={16}
                        className="text-fg-muted shrink-0"
                        aria-hidden="true"
                      />
                      {t('draftEditInput')}
                    </DraftLink>
                    <HelpTip label={t('draftEditInput')}>
                      {t('draftEditInputHelp')}
                    </HelpTip>
                  </div>
                  <div className="flex items-center gap-1">
                    <DraftButton
                      secondary
                      className="!text-fg-strong hover:!bg-sunken focus-visible:!bg-accent-soft flex-1 !justify-start gap-2 !border-transparent !bg-transparent !px-3 !shadow-none focus-visible:!ring-0 focus-visible:!outline-none"
                      disabled={
                        regenerate.isPending ||
                        !draft.actions.regenerate.allowed
                      }
                      onClick={() =>
                        regenerate.mutate(undefined, {
                          onSuccess: (job) =>
                            navigate(
                              href(
                                `/drafts/${workspace.id}/generations/${job.id}`
                              )
                            ),
                        })
                      }
                    >
                      <RotateCcw
                        size={16}
                        className={`text-fg-muted shrink-0 ${regenerate.isPending ? 'motion-safe:animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      {regenerate.isPending
                        ? t('startingGeneration')
                        : t('draftRegenerate')}
                    </DraftButton>
                    <HelpTip label={t('draftRegenerate')}>
                      {t('draftRegenerateHelp')}
                    </HelpTip>
                  </div>
                  {!draft.actions.regenerate.allowed && (
                    <p className="text-caption text-fg-muted">
                      {draft.actions.regenerate.reason}
                    </p>
                  )}
                  <DraftLink
                    to={`/drafts/${workspace.id}/history?selected=${draft.id}`}
                    className="!text-fg-strong hover:bg-sunken focus-visible:bg-accent-soft w-full rounded-lg px-3 hover:!no-underline focus-visible:!outline-none"
                  >
                    <History
                      size={16}
                      className="text-fg-muted shrink-0"
                      aria-hidden="true"
                    />
                    {t('draftHistory')}
                  </DraftLink>
                  {regenerate.isError && (
                    <DraftError error={regenerate.error} />
                  )}
                </div>
              </details>
            </div>
            <div className="border-border mt-6 border-t pt-6">
              <ReadinessPanel draft={draft} onCitation={openCitation} />
            </div>
          </Paper>
        </aside>
      </div>
      {citation && (
        <CitationDetails
          citation={citation}
          onClose={() => setCitation(null)}
        />
      )}
      {showSnapshot && (
        <SnapshotDetails
          snapshot={snapshot}
          fields={template.fields}
          onClose={() => setShowSnapshot(false)}
        />
      )}
      {/* Mounted only while open, so each opening starts at the format step */}
      {showExport && (
        <ExportDraftDialog
          draft={draft}
          open
          onClose={() => {
            setShowExport(false)
            // A link to an earlier export opens it once; reopening starts a new export
            if (params.has('exportId'))
              setParams(
                (prev) => {
                  prev.delete('exportId')
                  return prev
                },
                { replace: true }
              )
          }}
          resumeExportId={params.get('exportId') ?? undefined}
        />
      )}
      <ReviewHandoffSummary
        draft={draft}
        open={showReview}
        onClose={() => setShowReview(false)}
      />
    </>
  )
}
export default function DraftPreviewPage() {
  const { t } = useTranslation('drafting')

  const { workspaceId, draftVersionId } = useParams()
  const query = useDraftVersion(draftVersionId)
  const workspace = useWorkspace(workspaceId)
  const template = useTemplate(query.data?.templateVersionId)
  if (
    query.isPending ||
    workspace.isPending ||
    (query.data?.templateVersionId && template.isPending)
  )
    return (
      <DraftLoading message={t('loadingThisDraftVersionAndItsReferences')} />
    )
  if (query.isError || workspace.isError || template.isError)
    return (
      <DraftError
        error={query.error ?? workspace.error ?? template.error}
        retry={() => {
          void query.refetch()
          void workspace.refetch()
          if (query.data?.templateVersionId) void template.refetch()
        }}
      />
    )
  const snapshot = workspace.data?.snapshots.find(
    (value) => value.id === query.data?.snapshotId
  )
  if (
    !query.data ||
    !workspace.data ||
    !template.data ||
    !snapshot ||
    query.data.workspaceId !== workspaceId ||
    snapshot.templateVersionId !== query.data.templateVersionId
  )
    return (
      <DraftError
        error={
          new DraftUiError(
            'thisVersionOrItsExactReferencesAreUnavailableNoSubstituteVersionHasBeenOpened',
            404
          )
        }
      />
    )
  return (
    <Preview
      key={query.data.id}
      draft={query.data}
      workspace={workspace.data}
      template={template.data}
      snapshot={snapshot}
    />
  )
}
