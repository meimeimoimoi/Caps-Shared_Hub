import { DraftUiError } from '@/features/drafting/utils/DraftUiError'
import { useDraftPresentation } from '@/features/drafting/hooks/useDraftPresentation'
import { Trans, useTranslation } from 'react-i18next'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Modal } from '@/components/ui/feedback/modal'
import { LoaderCircle } from 'lucide-react'
import { Toast } from '@/components/ui/feedback/toast'
import {
  errorToast,
  type ToastContent,
} from '@/components/ui/feedback/toast-content'
import { ApiError } from '@/lib/api-client'
import { isDraftMock } from '@/features/drafting/api/dataSource'
import {
  useDraftHref,
  useDraftVersion,
  useTemplate,
  useWorkspace,
} from '@/features/drafting/hooks/useDrafting'
import { useDraftInput } from '@/features/drafting/hooks/useDraftInput'
import { ConfirmInputSummary } from '@/features/drafting/components/ConfirmInputSummary'
import { SchemaForm } from '@/features/drafting/components/SchemaForm'
import {
  InputSummary,
  SnapshotDetails,
} from '@/features/drafting/components/SnapshotDetails'
import {
  DraftHeading,
  DraftButton,
  DraftLink,
  DraftLoading,
  DraftError,
  Paper,
} from '@/features/drafting/components/DraftUi'

import type {
  DraftIssue,
  Snapshot,
  TemplateVersion,
  Workspace,
} from '@/features/drafting/types'
import { TemplateLayout } from '@/features/drafting/components/TemplateLayout'

function InputEditor({
  workspace,
  template,
  source,
  fromVersion,
  issues = [],
}: {
  workspace: Workspace
  template: TemplateVersion
  source?: Snapshot
  fromVersion?: string
  issues?: DraftIssue[]
}) {
  const display = useDraftPresentation()

  const { t } = useTranslation('drafting')

  const editor = useDraftInput(workspace, template, source)
  const [selected, setSelected] = useState<Snapshot | null>(null)
  const [toast, setToast] = useState<ToastContent | null>(null)
  const clearToast = useCallback(() => setToast(null), [])
  const href = useDraftHref()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [activeField, setActiveField] = useState(params.get('field'))
  const fieldToFocus = activeField
  const issueFieldIds = new Set(
    issues.map((issue) => issue.fieldId).filter(Boolean)
  )
  const fieldsToReview = template.fields.filter((field) =>
    issueFieldIds.has(field.id)
  )
  const activeIndex = fieldsToReview.findIndex(
    (field) => field.id === fieldToFocus
  )
  const editedCount = fieldsToReview.filter(
    (field) =>
      (editor.input[field.id] ?? '').trim() !==
      (source?.input[field.id] ?? '').trim()
  ).length
  useEffect(() => {
    if (!fieldToFocus) return
    const frame = requestAnimationFrame(() => {
      const field = document.getElementById(`draft-field-${fieldToFocus}`)
      field?.focus()
      field?.scrollIntoView({ block: 'center' })
    })
    return () => cancelAnimationFrame(frame)
  }, [fieldToFocus])
  const conflict =
    (editor.save.error instanceof ApiError &&
      editor.save.error.status === 409) ||
    (editor.confirm.error instanceof ApiError &&
      editor.confirm.error.status === 409)
  return (
    <>
      <DraftHeading
        title={workspace.title}
        description={
          source
            ? t('revisionDescription', {
                version: display.number(source.version),
              })
            : t(
                'enterTheFactsAndAmountsForThisDocumentOnlyConfirmedInputCanBeUsedToCreateADraft'
              )
        }
        step={editor.dialog ? 2 : 1}
      >
        <DraftLink
          to={
            fromVersion
              ? `/drafts/${workspace.id}/versions/${fromVersion}`
              : '/drafts'
          }
        >
          {source ? t('cancelRevision') : t('allWorkspaces')}
        </DraftLink>
      </DraftHeading>
      <div
        className={`grid items-start gap-6 ${template.hasFile ? 'lg:grid-cols-2' : 'lg:grid-cols-[minmax(0,1fr)_300px]'}`}
      >
        <Paper>
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 text-sm">
            <p className="text-fg-muted">
              {t('inputRevision', {
                template: display.number(template.version),
                revision: display.number(editor.revision),
              })}
            </p>
            <span className="rounded-control bg-sunken px-3 py-1">
              {editor.dirty
                ? t('unsavedChanges')
                : t('workingInputNotConfirmed')}
            </span>
          </div>
          {fieldsToReview.length > 0 && (
            <section
              aria-label={t('batchReviewFields')}
              className="border-border bg-paper [&_button:focus-visible]:bg-accent-soft sticky top-24 z-10 mb-5 space-y-3 rounded-2xl border p-4 shadow-sm [&_:focus-visible]:!ring-0 [&_:focus-visible]:!outline-none"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">
                  {t('batchReviewFields')}
                </h2>
                <HelpTip label={t('batchReviewFields')}>
                  {t('batchReviewHelp')}
                </HelpTip>
              </div>
              <CustomSelect
                label={t('batchChooseField')}
                placeholder={t('batchChooseField')}
                value={activeIndex >= 0 ? (fieldToFocus ?? '') : ''}
                disabled={editor.busy}
                onChange={setActiveField}
                options={fieldsToReview.map((field) => ({
                  value: field.id,
                  label: field.label,
                }))}
                className="text-sm [&>span]:sr-only"
                triggerClassName="shadow-none focus-visible:ring-0 focus-visible:!outline-none"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-fg-muted text-xs">
                  {t('batchEditedCount', {
                    edited: editedCount,
                    total: fieldsToReview.length,
                  })}
                </span>
                <DraftButton
                  secondary
                  disabled={
                    editor.busy || activeIndex === fieldsToReview.length - 1
                  }
                  onClick={() =>
                    setActiveField(
                      fieldsToReview[activeIndex + 1]?.id ??
                        fieldsToReview[0].id
                    )
                  }
                >
                  {t('batchNextField')}
                </DraftButton>
              </div>
            </section>
          )}
          {isDraftMock && template.schemaNote && (
            <p className="rounded-control bg-warning-soft text-caption text-warning mb-6 p-4">
              {template.schemaNote}
            </p>
          )}
          {Object.keys(editor.errors).length > 0 && (
            <div
              role="alert"
              className="rounded-control border-danger/30 bg-danger-soft text-danger mb-6 border p-4"
            >
              <p className="font-semibold">
                {t('checkTheFollowingFieldsBeforeConfirmation')}
              </p>
              <ul className="mt-2 space-y-1">
                {Object.entries(editor.errors).map(([field, message]) => (
                  <li key={field}>
                    <a
                      className="underline"
                      href={`#draft-field-${field}`}
                      onClick={(event) => {
                        event.preventDefault()
                        document.getElementById(`draft-field-${field}`)?.focus()
                      }}
                    >
                      {message}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <form
            noValidate
            onSubmit={(event) => {
              event.preventDefault()
              editor.openConfirm()
            }}
          >
            <SchemaForm
              fields={template.fields}
              input={editor.input}
              errors={editor.errors}
              disabled={editor.busy}
              setValue={editor.setValue}
              focusField={fieldToFocus}
            />
            <div className="border-border mt-8 flex flex-wrap items-center justify-between gap-4 border-t pt-5">
              <p role="status" className="text-caption text-fg-muted">
                {editor.savedAt
                  ? `${isDraftMock ? t('savedInDemoMemory') : t('saved')} · ${display.timestamp(editor.savedAt)}`
                  : t('notSavedYet')}
              </p>
              <div className="flex flex-wrap gap-3">
                <DraftButton
                  secondary
                  disabled={editor.busy || !editor.dirty}
                  onClick={() => void editor.saveInput()}
                >
                  {editor.save.isPending ? t('saving') : t('saveInput')}
                </DraftButton>
                <DraftButton type="submit" disabled={editor.busy}>
                  {t('reviewConfirm')}
                </DraftButton>
              </div>
            </div>
          </form>
          {editor.save.isError && (
            <div className="mt-5">
              <DraftError error={editor.save.error} />
            </div>
          )}
          {conflict && (
            <div className="mt-4 space-y-3">
              <p className="text-fg-muted text-sm">
                {t(
                  'yourLocalValuesHaveBeenKeptLoadTheSavedRevisionToCompareBeforeChoosingToSaveThem'
                )}
              </p>
              <DraftButton
                secondary
                disabled={editor.busy}
                onClick={() => void editor.compareSaved()}
              >
                {t('compareWithSavedRevision')}
              </DraftButton>
            </div>
          )}
          {editor.reload.isError && <DraftError error={editor.reload.error} />}
          {editor.remote && (
            <div className="border-border mt-5 border-t pt-5">
              <h2 className="text-h2">
                {t('savedRevision')}
                {editor.remote.revision}
              </h2>
              <InputSummary
                input={editor.remote.input}
                fields={template.fields}
              />
              <DraftButton secondary onClick={editor.keepLocalAgainstRemote}>
                {t('keepMyInputAndUseThisRevisionForTheNextSave')}
              </DraftButton>
            </div>
          )}
        </Paper>
        <aside className="space-y-5 lg:sticky lg:top-6">
          {template.hasFile && (
            <TemplateLayout
              template={template}
              input={editor.input}
              setValue={editor.setValue}
              disabled={editor.busy}
            />
          )}
          <Paper>
            <h2 className="text-h2">{t('inputVersions')}</h2>
            <p className="text-fg-muted mt-3 text-sm">
              {t(
                'snapshotsAreImmutableSavingWorkingInputDoesNotConfirmASnapshotOrChangeAnExistingDraft'
              )}
            </p>
            <ul className="mt-5 space-y-3">
              {workspace.snapshots.map((snapshot) => (
                <li key={snapshot.id}>
                  <button
                    onClick={() => setSelected(snapshot)}
                    className="text-accent-text min-h-11 text-left action-compact"
                  >
                    {t('snapshotConfirmed', {
                      version: display.number(snapshot.version),
                    })}
                  </button>
                  <p className="text-caption text-fg-muted">
                    {display.timestamp(snapshot.confirmedAt)}
                  </p>
                </li>
              ))}
            </ul>
            {!workspace.snapshots.length && (
              <p className="text-caption text-fg-muted mt-5">
                {t('noConfirmedSnapshotsYet')}
              </p>
            )}
            <DraftLink to={`/drafts/${workspace.id}/history`}>
              {t('draftHistory')}
            </DraftLink>
          </Paper>
          <p className="text-caption text-fg-muted px-1 text-pretty">
            {t(
              'amountsAreUserprovidedInputThisFormDoesNotCalculateTaxOrDetermineDeductibility'
            )}
          </p>
        </aside>
      </div>
      {selected && (
        <SnapshotDetails
          snapshot={selected}
          fields={template.fields}
          onClose={() => setSelected(null)}
        />
      )}
      {toast && <Toast message={toast} onDone={clearToast} />}
      {editor.dialog && (
        <Modal
          title={
            editor.confirmed
              ? t('confirmedSnapshotTitle', {
                  version: display.number(editor.confirmed.version),
                })
              : t('confirmYourInputSnapshot')
          }
          closeLabel={t('backToInput')}
          preventClose={editor.confirm.isPending}
          onClose={() => editor.setDialog(false)}
          // The lock warning (or, after confirming, when and what a retry keeps) sits in a HelpTip by the title
          titleAddon={
            <HelpTip label={t('confirmYourInputSnapshot')}>
              <Trans
                ns="drafting"
                i18nKey={
                  editor.confirmed
                    ? 'confirmedSnapshotHelp'
                    : 'confirmationCreatesAnImmutableInputVersionCheckEveryValueBeforeContinuing'
                }
                values={
                  editor.confirmed
                    ? {
                        time: display.timestamp(editor.confirmed.confirmedAt),
                      }
                    : undefined
                }
                components={{ b: <strong className="font-semibold" /> }}
              />
            </HelpTip>
          }
          footer={
            <>
              <DraftButton
                secondary
                disabled={editor.confirm.isPending}
                onClick={() => editor.setDialog(false)}
              >
                {t('backToInput')}
              </DraftButton>
              <DraftButton
                disabled={editor.confirm.isPending || !editor.acknowledged}
                onClick={() =>
                  editor.confirm.mutate(undefined, {
                    onSuccess: (job) => {
                      editor.guard.allowNavigation.current = true
                      navigate(
                        href(`/drafts/${workspace.id}/generations/${job.id}`)
                      )
                    },
                    // A failure closes the dialog and shows as a toast; reopening it offers the retry
                    onError: (error) => {
                      editor.setDialog(false)
                      setToast(errorToast(display.error(error)))
                    },
                  })
                }
              >
                {editor.confirm.isPending
                  ? t('confirmingStarting')
                  : editor.confirmed
                    ? t('retryGenerationWithThisSnapshot')
                    : t('confirmGenerate')}
              </DraftButton>
            </>
          }
        >
          {/* The AI answers within about two minutes; meanwhile show that it works instead of a frozen form */}
          {editor.confirm.isPending ? (
            <DraftGeneratingWait />
          ) : (
            <>
              {/* A count, the empty fields and values on request: 85 rows made the dialog a second form */}
              <ConfirmInputSummary
                input={editor.confirmed?.input ?? editor.input}
                fields={template.fields}
              />
              <label className="border-border -mx-5 mt-5 flex cursor-pointer items-start gap-3 border-t px-5 pt-4 text-sm md:-mx-6 md:px-6">
                <input
                  type="checkbox"
                  className="app-custom-checkbox mt-0.5 shrink-0 focus-visible:!outline-none"
                  checked={editor.acknowledged}
                  disabled={editor.confirm.isPending}
                  onChange={(event) =>
                    editor.setAcknowledged(event.target.checked)
                  }
                />
                <span>
                  {t(
                    'iHaveCheckedThisInputItRepresentsTheDataIAmProvidingNotProfessionalVerification'
                  )}
                </span>
              </label>
            </>
          )}
        </Modal>
      )}
      {editor.guard.blocker.state === 'blocked' && (
        <Modal
          title={t('leaveUnsavedInput')}
          closeLabel={t('keepEditing')}
          onClose={() => editor.guard.blocker.reset?.()}
          description={t(
            'yourLatestChangesHaveNotBeenSavedLeaveToDiscardThemOrKeepEditingAndSaveFirst'
          )}
          footer={
            <>
              <DraftButton
                secondary
                onClick={() => editor.guard.blocker.reset?.()}
              >
                {t('keepEditing')}
              </DraftButton>
              <DraftButton onClick={() => editor.guard.blocker.proceed?.()}>
                {t('leavePage')}
              </DraftButton>
            </>
          }
        />
      )}
    </>
  )
}
export default function DraftInputPage() {
  const { t } = useTranslation('drafting')

  const { workspaceId } = useParams()
  const [params] = useSearchParams()
  const workspace = useWorkspace(workspaceId)
  const template = useTemplate(workspace.data?.templateVersionId)
  const fromVersion = params.get('fromVersion') ?? undefined
  const version = useDraftVersion(fromVersion)
  if (
    workspace.isPending ||
    (workspace.data?.templateVersionId && template.isPending) ||
    (fromVersion && version.isPending)
  )
    return <DraftLoading message={t('loadingWorkingInput')} />
  if (workspace.isError || template.isError || (fromVersion && version.isError))
    return (
      <DraftError
        error={workspace.error ?? template.error ?? version.error}
        retry={() => {
          void workspace.refetch()
          if (workspace.data?.templateVersionId) void template.refetch()
          if (fromVersion) void version.refetch()
        }}
      />
    )
  if (workspace.data && !workspace.data.templateVersionId)
    return (
      <Paper>
        <h2 className="text-lg font-semibold wrap-anywhere">{workspace.data.title}</h2>
        <p className="my-4">{t('noInputTemplate')}</p>
        <div className="flex flex-wrap gap-3">
          <DraftLink to="/drafts">{t('backToMyDrafts')}</DraftLink>
          <DraftLink to="/cases">{t('openReviewCases')}</DraftLink>
        </div>
      </Paper>
    )
  if (!workspace.data || !template.data || !template.data.fields.length)
    return (
      <DraftError
        error={new DraftUiError('workspaceOrInputSchemaUnavailable')}
      />
    )
  const sourceId = params.get('fromSnapshot') ?? version.data?.snapshotId
  const source = sourceId
    ? workspace.data.snapshots.find((snapshot) => snapshot.id === sourceId)
    : undefined
  if (
    (sourceId && !source) ||
    (fromVersion && version.data?.workspaceId !== workspaceId)
  )
    return (
      <DraftError
        error={
          new DraftUiError('theRevisionSourceDoesNotBelongToThisWorkspace', 404)
        }
      />
    )
  return (
    <InputEditor
      key={`${workspaceId}:${sourceId ?? 'working'}`}
      workspace={workspace.data}
      template={template.data}
      source={source}
      fromVersion={fromVersion}
      issues={version.data?.assessment.issues}
    />
  )
}

/** Shown while the draft is generated: the request waits for the AI service (up to about two minutes). */
function DraftGeneratingWait() {
  const { t } = useTranslation('drafting')
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const timer = window.setInterval(() => setSeconds((s) => s + 1), 1000)
    return () => window.clearInterval(timer)
  }, [])
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-72 flex-col items-center justify-center gap-4 text-center"
    >
      <LoaderCircle
        size={32}
        aria-hidden="true"
        className="text-accent motion-safe:animate-spin"
      />
      <h2 className="text-h2">{t('creatingYourDraft')}</h2>
      <p className="text-fg-muted max-w-md text-sm">{t('draftWaitBody')}</p>
      <p className="num text-fg-strong text-sm font-semibold">
        {t('draftWaitElapsed', { time: clock })}
      </p>
      {seconds >= 90 && (
        <p className="text-warning max-w-md text-sm">{t('draftWaitSlow')}</p>
      )}
    </div>
  )
}
