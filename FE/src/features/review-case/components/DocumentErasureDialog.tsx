import { useId, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Modal } from '@/components/ui/feedback/modal'
import {
  getDocumentErasure,
  requestDocumentErasure,
  retryDocumentErasure,
  type ClientDocument,
  type ErasureCopyStatus,
} from '@/features/review-case/api/reviewCaseApi'
import { fieldClass } from '@/features/review-case/ui'
import { ApiError } from '@/lib/api-client'
import { useAuthStore } from '@/features/auth'

interface DocumentErasureDialogProps {
  initialDocumentId: string
  documents: Pick<ClientDocument, 'id' | 'title'>[]
  documentsLoading: boolean
  documentsError: boolean
  onRefreshDocuments: () => void
  onClose: () => void
}

const statuses: ErasureCopyStatus[] = ['Pending', 'Held', 'AwaitingDispute', 'Retained', 'NeedsRetry', 'ManualReview', 'Confirmed']

export function DocumentErasureDialog({
  initialDocumentId,
  documents,
  documentsLoading,
  documentsError,
  onRefreshDocuments,
  onClose,
}: DocumentErasureDialogProps) {
  const { t } = useTranslation(['reviewCase', 'common'])
  const id = useId()
  const [documentId, setDocumentId] = useState(initialDocumentId)
  const client = useQueryClient()
  const session = useAuthStore(s => s.sessionScope)
  const queryKey = ['private', 'document-erasure', session, documentId]
  const request = useQuery({
    queryKey,
    enabled: Boolean(documentId),
    retry: false,
    queryFn: async ({ signal }) => {
      try {
        return await getDocumentErasure(documentId, signal)
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null
        throw error
      }
    },
  })
  const action = useMutation({
    mutationFn: (mode: 'submit' | 'process') =>
      mode === 'submit' ? requestDocumentErasure(documentId) : retryDocumentErasure(documentId),
    onSuccess: (state) => {
      if (session === useAuthStore.getState().sessionScope) client.setQueryData(queryKey, state)
    },
  })
  const counts = new Map<ErasureCopyStatus, number>()
  for (const copy of request.data?.copies ?? []) {
    counts.set(copy.status, (counts.get(copy.status) ?? 0) + 1)
  }
  const manual = counts.has('ManualReview')
  const needsRetry = manual || counts.has('NeedsRetry') || request.data?.inventoryVerified === false
  const held = counts.has('Held')
  const awaitingDispute = counts.has('AwaitingDispute')
  const retained = counts.has('Retained')
  const onlyRetained = retained && !counts.has('Pending') && !needsRetry
  const complete = request.data?.isComplete
  const waitingForExternalScope = request.data?.workflowComplete === true &&
    request.data.externalScopeComplete === false
  const external = request.data?.externalCopies ?? []
  const needsRecheck = external.length > 0 && request.data?.externalScopeComplete === false &&
    external.every(copy => copy.state === 'Confirmed' || copy.state === 'NotPresent')
  const statusLabel = complete
    ? 'done'
    : waitingForExternalScope ? 'externalPending' : awaitingDispute ? 'awaitingDispute' : needsRetry ? 'storageError' : held ? 'held' : retained ? 'retained' : 'ready'
  const loadStatus = () => {
    action.reset()
    void request.refetch()
  }

  return (
    <Modal
      title={t('request.erasure.open')}
      preventClose={action.isPending}
      onClose={onClose}
      footer={documentId && (
        <>
          <button type="button" className="btn btn-secondary" disabled={request.isFetching || action.isPending} onClick={loadStatus}>
            {t('request.erasure.refresh')}
          </button>
          {request.isSuccess && !manual && !complete && !awaitingDispute && !onlyRetained && !waitingForExternalScope && (
            <button
              type="button"
              className="btn btn-danger"
              disabled={request.isFetching || action.isPending || action.isError}
              onClick={() => action.mutate(request.data ? 'process' : 'submit')}
            >
              {action.isPending ? t('common:loading') : t(
                request.data ? (needsRetry ? 'request.erasure.retry' : 'request.erasure.process') : 'request.erasure.submit'
              )}
            </button>
          )}
        </>
      )}
    >
      <div className="mt-5 space-y-3">
        <label htmlFor={id} className="text-fg-strong block text-sm font-medium">
          {t('request.erasure.document')}
        </label>
        <select
          id={id}
          className={fieldClass}
          value={documentId}
          disabled={action.isPending || documentsLoading}
          onChange={(event) => {
            action.reset()
            setDocumentId(event.target.value)
          }}
        >
          <option value="">{t('request.erasure.choose')}</option>
          {documents.map((document) => (
            <option key={document.id} value={document.id}>{document.title}</option>
          ))}
        </select>
        {documentsError && (
          <div role="alert" className="text-danger flex flex-wrap items-center gap-2 text-sm">
            {t('request.erasure.documentsError')}
            <button type="button" className="btn btn-secondary" onClick={onRefreshDocuments}>{t('retry')}</button>
          </div>
        )}
        {!documentsLoading && !documentsError && documents.length === 0 && (
          <p className="text-fg-muted text-sm">{t('request.erasure.empty')}</p>
        )}
        {documentId && request.isFetching && !request.data && (
          <p role="status" className="text-fg-muted text-sm">{t('common:loading')}</p>
        )}
        {request.isError && <p role="alert" className="text-danger text-sm">{t('request.erasure.loadError')}</p>}
        {request.isSuccess && request.data === null && (
          <p className="text-fg-muted text-sm">{t('request.erasure.none')}</p>
        )}
        {request.data && !request.isError && (
          <div role="status" className="border-border-subtle bg-sunken space-y-2 rounded-lg border p-3 text-sm">
            <p className={complete ? 'text-success font-medium' : needsRetry || held || awaitingDispute || retained ? 'text-warning font-medium' : 'text-fg-strong'}>
              {t(`request.erasure.${statusLabel}`)}
            </p>
            {needsRetry && held && <p className="text-warning">{t('request.erasure.held')}</p>}
            <ul className="text-fg-muted flex flex-wrap gap-x-4 gap-y-1">
              {statuses.filter((status) => counts.has(status)).map((status) => (
                <li key={status}>{t(`request.erasure.status.${status}`, { count: counts.get(status) })}</li>
              ))}
            </ul>
            {needsRecheck ? <p className="text-warning">{t('request.erasure.recheck')}</p> :
              external.length > 0 && (
                <ul className="space-y-1 border-t pt-2">
                  {external.map(({ location, state }, index) => (
                    <li key={[location, index].join('-')} className="flex flex-wrap justify-between gap-x-3">
                      <span>{t(`request.erasure.place.${location}`)}</span>
                      <span className={state === 'OutsideControl' || state === 'Retained' ? 'text-warning' : 'text-fg-muted'}>
                        {t(`request.erasure.result.${state}`)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
          </div>
        )}
        {action.isError && (
          <p role="alert" className="text-danger text-sm">
            {t(action.error instanceof ApiError && action.error.status === 409
              ? 'request.erasure.conflict'
              : 'request.erasure.actionError')}
          </p>
        )}
      </div>
    </Modal>
  )
}
