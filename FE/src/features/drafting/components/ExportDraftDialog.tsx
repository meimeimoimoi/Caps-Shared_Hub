import { DraftUiError } from '@/features/drafting/utils/DraftUiError'
import { useDraftPresentation } from '@/features/drafting/hooks/useDraftPresentation'
import { Trans, useTranslation } from 'react-i18next'
import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { FileDown, CircleAlert } from 'lucide-react'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { Modal } from '@/components/ui/feedback/modal'
import { ApiError } from '@/lib/api-client'
import { draftApi } from '../api/draftApi'
import { isDraftMock } from '../api/dataSource'
import { draftKeys } from '../api/queryKeys'
import { useDraftAction, useDraftContext } from '../hooks/useDrafting'

import { DraftButton, DraftError, DraftLoading } from './DraftUi'
import { safeSourceUrl } from '../utils/sourceUrl'
import type { DraftVersion, ExportResult } from '../types'

export function ExportDraftDialog({
  draft,
  open,
  onClose,
  resumeExportId: resumeFromUrl,
}: {
  draft: DraftVersion
  open: boolean
  onClose: () => void
  resumeExportId?: string
}) {
  const display = useDraftPresentation()

  const { t } = useTranslation('drafting')

  const ctx = useDraftContext()
  const [acknowledged, setAcknowledged] = useState(false)
  const [format, setFormat] = useState('')
  const [result, setResult] = useState<ExportResult | null>(null)
  const [downloadError, setDownloadError] = useState<Error | null>(null)
  const [downloadStarted, setDownloadStarted] = useState(false)
  const [clock, setClock] = useState(() => Date.now())
  // Set once the user asks for another file, so the export named in the URL stops taking over
  const [startedOver, setStartedOver] = useState(false)
  const resumeExportId = startedOver ? undefined : resumeFromUrl
  const exportKey = useRef(crypto.randomUUID())
  const failedDownload = useRef(false)
  const quote = useQuery({
    queryKey: draftKeys.item(ctx.scope, ctx.scenario, 'quote', draft.id),
    queryFn: ({ signal }) => draftApi.quote(draft.id, { ...ctx, signal }),
    enabled: open && !result && !resumeExportId,
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: false,
  })
  const resumed = useQuery({
    queryKey: draftKeys.item(ctx.scope, ctx.scenario, 'export', resumeExportId),
    queryFn: ({ signal }) =>
      draftApi.exportResult(resumeExportId!, { ...ctx, signal }),
    enabled: open && Boolean(resumeExportId),
    retry: false,
  })
  const currentResult = result ?? resumed.data
  const selectedFormat = format || quote.data?.formats[0] || ''
  const submit = useDraftAction(async (_: void, context) => {
    const output = await draftApi.export(
      draft.id,
      quote.data!.id,
      selectedFormat,
      exportKey.current,
      context
    )
    if (output.draftVersionId !== draft.id)
      throw new DraftUiError(
        'theReturnedExportDoesNotMatchThisDraftDownloadHasBeenBlocked'
      )
    return output
  })
  const reconcile = useDraftAction(async (_: void, context) => {
    const output = await draftApi.exportResult(currentResult!.id, context)
    if (output.draftVersionId !== draft.id)
      throw new DraftUiError('theReturnedArtifactBelongsToAnotherDraftVersion')
    return output
  })
  useEffect(() => {
    const expiresAt = quote.data?.expiresAt
    if (!expiresAt) return
    const remaining = Date.parse(expiresAt) - Date.now()
    if (!Number.isFinite(remaining)) return
    const timer = setTimeout(
      () => setClock(Date.now()),
      Math.max(0, Math.min(remaining, 2147483647))
    )
    return () => clearTimeout(timer)
  }, [quote.data?.expiresAt])
  const expired = Boolean(
    quote.data?.expiresAt &&
    Date.parse(quote.data.expiresAt) <= Math.max(clock, quote.dataUpdatedAt)
  )
  const busy = submit.isPending || reconcile.isPending
  /** Saves the artifact; true when the browser download was started */
  function download(target: ExportResult | null | undefined = currentResult) {
    const currentResult = target
    if (
      !currentResult ||
      currentResult.status !== 'SUCCEEDED' ||
      currentResult.draftVersionId !== draft.id
    )
      return false
    try {
      if (
        ctx.scenario === 'artifact-download-failed' &&
        !failedDownload.current
      ) {
        failedDownload.current = true
        throw new DraftUiError(
          'simulatedDownloadFailureTheArtifactAlreadyExistsRetryTheDownloadWithoutExportingOrChargingAgain'
        )
      }
      const link = document.createElement('a')
      let objectUrl: string | undefined
      if (currentResult.blob !== undefined) {
        objectUrl = URL.createObjectURL(currentResult.blob)
        link.href = objectUrl
      } else if (currentResult.text !== undefined) {
        objectUrl = URL.createObjectURL(
          new Blob([currentResult.text], { type: 'text/plain;charset=utf-8' })
        )
        link.href = objectUrl
      } else {
        const url = safeSourceUrl(currentResult.downloadUrl)
        if (!url)
          throw new DraftUiError(
            'theArtifactHasNoValidDownloadUrlRetrieveTheExistingArtifactAgain'
          )
        link.href = url
      }
      link.download = currentResult.filename ?? 'shared-hub-draft.pdf'
      link.rel = 'noopener noreferrer'
      document.body.append(link)
      link.click()
      link.remove()
      if (objectUrl) setTimeout(() => URL.revokeObjectURL(objectUrl!), 1000)
      setDownloadError(null)
      setDownloadStarted(true)
      return true
    } catch (error) {
      setDownloadError(
        error instanceof Error ? error : new DraftUiError('downloadFailed')
      )
      return false
    }
  }
  // One step: confirming exports and downloads right away, then closes.
  // The result view below stays only as a fallback (pending billing or a failed download).
  const exportAndDownload = (output: ExportResult) => {
    setResult(output)
    if (download(output)) onClose()
  }
  /** Back to the format step for a new export; the earlier file stays retrievable */
  const startOver = () => {
    setResult(null)
    setDownloadStarted(false)
    setDownloadError(null)
    setAcknowledged(false)
    setStartedOver(true)
    exportKey.current = crypto.randomUUID()
    submit.reset()
    reconcile.reset()
    void quote.refetch()
  }
  if (!open) return null
  const wrongVersion =
    currentResult && currentResult.draftVersionId !== draft.id
  return (
    <Modal
      title={t('exportDialogTitle', { version: display.number(draft.version) })}
      titleAddon={
        <HelpTip label={t('exportDraft')}>{t('exportDraftHelp')}</HelpTip>
      }
      bodyClassName="[&_:focus-visible]:!outline-none [&_:focus-visible]:!ring-0 [&_button:focus-visible]:bg-accent-soft"
      closeLabel={t('closeExportDialog')}
      preventClose={busy}
      onClose={onClose}
      footer={
        <>
          {currentResult && !wrongVersion ? (
            currentResult.status === 'PENDING_RECONCILIATION' ? (
              <DraftButton
                disabled={busy}
                onClick={() =>
                  reconcile.mutate(undefined, { onSuccess: exportAndDownload })
                }
              >
                {t('checkTransactionStatus')}
              </DraftButton>
            ) : (
              <>
                <DraftButton secondary disabled={busy} onClick={startOver}>
                  {t('exportAnotherFile')}
                </DraftButton>
                <DraftButton disabled={busy} onClick={() => download()}>
                {downloadStarted
                  ? t('downloadArtifactAgain')
                  : t('downloadArtifact')}
                </DraftButton>
              </>
            )
          ) : (
            !resumeExportId && (
              <DraftButton
                disabled={
                  busy ||
                  !acknowledged ||
                  !quote.data?.eligibility.allowed ||
                  expired ||
                  !selectedFormat ||
                  quote.data?.draftVersionId !== draft.id
                }
                onClick={() =>
                  submit.mutate(undefined, { onSuccess: exportAndDownload })
                }
              >
                {submit.isPending ? t('exporting') : t('confirmExport')}
              </DraftButton>
            )
          )}
        </>
      }
    >
      <div className="border-border mt-5 flex items-center gap-3 border-b pb-5">
        <span
          className="bg-accent-soft text-accent-text inline-flex size-10 shrink-0 items-center justify-center rounded-xl"
          aria-hidden="true"
        >
          <FileDown size={20} />
        </span>
        <h3 className="text-fg-strong min-w-0 flex-1 text-sm leading-6 font-semibold break-words">
          {draft.title}
        </h3>
        {/* Price as a quiet pill; the full sentence is kept for screen readers */}
        {!isDraftMock && (
          <span
            title={t('freeDraftExport')}
            className="bg-success-soft text-success shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold"
          >
            {t('exportFree')}
            <span className="sr-only">. {t('freeDraftExport')}</span>
          </span>
        )}
      </div>
      {wrongVersion ? (
        <DraftError
          error={
            new DraftUiError(
              'thisArtifactBelongsToADifferentDraftVersionNoDownloadIsAvailableHere'
            )
          }
        />
      ) : currentResult ? (
        <div className="mt-5 space-y-3">
          {isDraftMock && currentResult.message && (
            <p role="status" className="rounded-control bg-sunken p-4 text-sm">
              {display.demoCopy(currentResult.message)}
            </p>
          )}
          {currentResult.filename && (
            <p className="text-fg-strong text-sm font-medium break-all">
              {currentResult.filename}
            </p>
          )}
          {downloadStarted && (
            <p role="status" className="text-success text-sm">
              {t('downloadRequestedYouCanRetrieveThisSameArtifactAgain')}
            </p>
          )}
        </div>
      ) : resumeExportId ? (
        resumed.isPending ? (
          <DraftLoading message={t('retrievingTheExistingArtifact')} />
        ) : (
          <DraftError
            error={resumed.error}
            retry={() => void resumed.refetch()}
          />
        )
      ) : (
        <>
          {quote.isPending ? (
            <DraftLoading message={t('loadingExportConditions')} />
          ) : quote.isError ? (
            <div className="mt-5">
              <DraftError
                error={quote.error}
                retry={() => void quote.refetch()}
              />
            </div>
          ) : (
            <div className="mt-5 space-y-4">
              {isDraftMock && quote.data?.description && (
                <p className="text-fg-muted text-sm">
                  {display.demoCopy(quote.data.description)}
                </p>
              )}
              {!quote.data?.eligibility.allowed && (
                <p role="alert" className="text-danger text-sm">
                  {display.demoCopy(quote.data?.eligibility.reason) ||
                    t('exportIsUnavailable')}
                </p>
              )}
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <span>{t('format')}</span>
                  <HelpTip label={t('format')}>{t('exportFormatHelp')}</HelpTip>
                </div>
                <CustomSelect
                  value={selectedFormat}
                  onChange={setFormat}
                  disabled={busy}
                  label={t('format')}
                  options={(quote.data?.formats ?? []).map((value) => ({
                    value,
                    label:
                      value === 'txt'
                        ? t(isDraftMock ? 'txtDemoTextFile' : 'txtTextFile')
                        : value.toUpperCase(),
                  }))}
                  className="text-sm [&>span]:sr-only"
                  triggerClassName="shadow-none focus-visible:ring-0 focus-visible:!outline-none"
                  inlineMenu
                />
              </div>
              {expired && (
                <p role="alert" className="text-danger text-sm">
                  {t('thisQuoteHasExpiredReloadItAndConfirmTheNewConditions')}
                </p>
              )}
              {(expired ||
                (submit.error instanceof ApiError &&
                  submit.error.code === 'QUOTE_EXPIRED')) &&
                !busy && (
                  <DraftButton
                    secondary
                    onClick={() => {
                      setAcknowledged(false)
                      exportKey.current = crypto.randomUUID()
                      submit.reset()
                      void quote.refetch()
                    }}
                  >
                    {t('reloadQuote')}
                  </DraftButton>
                )}
              <div className="bg-accent-soft rounded-xl p-4">
                <div className="text-accent-text mb-3 flex items-center gap-2 text-sm font-semibold">
                  <CircleAlert
                    size={17}
                    className="shrink-0"
                    aria-hidden="true"
                  />
                  <span>{t('exportUnverifiedDraft')}</span>
                  <HelpTip label={t('exportUnverifiedDraft')}>
                    {t('disclaimer')}
                  </HelpTip>
                </div>
                <label className="text-fg flex cursor-pointer items-center gap-3 text-sm leading-6">
                  <input
                    type="checkbox"
                    checked={acknowledged}
                    disabled={busy}
                    className="app-custom-checkbox shrink-0 focus-visible:!outline-none"
                    onChange={(event) => setAcknowledged(event.target.checked)}
                  />
                  <span>
                    <Trans
                      t={t}
                      i18nKey="exportAcknowledge"
                      components={{
                        b: <strong className="text-fg-strong font-semibold" />,
                      }}
                    />
                  </span>
                </label>
              </div>
            </div>
          )}
        </>
      )}
      {submit.isError && (
        <div className="mt-4">
          <DraftError error={submit.error} />
          <p className="text-caption text-fg-muted mt-2">
            {t(
              'retryRetainsTheSameOperationReferenceATimeoutDoesNotConfirmTheBillingResult'
            )}
          </p>
        </div>
      )}
      {reconcile.isError && <DraftError error={reconcile.error} />}
      {downloadError && (
        <div className="mt-4">
          <DraftError error={downloadError} />
        </div>
      )}
    </Modal>
  )
}
