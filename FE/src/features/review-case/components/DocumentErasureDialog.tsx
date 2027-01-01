import { Toast } from '@/components/ui/feedback/toast'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Modal } from '@/components/ui/feedback/modal'
import {
  deleteDocument,
  getDeletionEligibility,
  getDocumentErasure,
  requestDocumentErasure,
  retryDocumentErasure,
  type ClientDocument,
  type ErasureCopyStatus,
} from '@/features/review-case/api/reviewCaseApi'
import { ArrowLeft, ChevronRight, CircleCheck, Clock3, Info, ShieldCheck, LockKeyhole, Send, Search, FileText, Files, LoaderCircle, RefreshCw } from 'lucide-react'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { ApiError } from '@/lib/api-client'
import { useAuthStore } from '@/features/auth'

interface DocumentErasureDialogProps {
  initialDocumentId: string
  documents: Pick<ClientDocument, 'id' | 'title'>[]
  documentsLoading: boolean
  documentsError: boolean
  onRefreshDocuments: () => void
  onDeleted: (id: string) => void
  onClose: () => void
}

const statuses: ErasureCopyStatus[] = ['Pending', 'Held', 'AwaitingDispute', 'Retained', 'NeedsRetry', 'ManualReview', 'Confirmed']

export function DocumentErasureDialog({
  initialDocumentId,
  documents,
  documentsLoading,
  documentsError,
  onRefreshDocuments,
  onDeleted,
  onClose,
}: DocumentErasureDialogProps) {
  const { t } = useTranslation(['reviewCase', 'common'])
  const [documentId, setDocumentId] = useState(initialDocumentId)
  const [search, setSearch] = useState('')
  const selected = documents.find(doc => doc.id === documentId)
  const matches = documents.filter(doc => doc.title.toLowerCase().includes(search.trim().toLowerCase()))
  const client = useQueryClient()
  const session = useAuthStore(s => s.sessionScope)
  const queryKey = ['private', 'document-erasure', session, documentId, 'eligibility']
  const lookup = useQuery({
    queryKey,
    enabled: Boolean(documentId),
    retry: false,
    queryFn: async ({ signal }) => {
      const { direct } = await getDeletionEligibility(documentId, signal)
      if (direct) return { direct, state: null }
      try {
        return { direct, state: await getDocumentErasure(documentId, signal) }
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return { direct, state: null }
        throw error
      }
    },
  })
  const direct = lookup.data?.direct === true
  const request = { ...lookup, data: lookup.data?.state }
  const action = useMutation({
    mutationFn: async (mode: 'submit' | 'process' | 'personal') => {
      if (mode === 'personal') {
        await deleteDocument(documentId)
        return null
      }
      return mode === 'submit' ? requestDocumentErasure(documentId) : retryDocumentErasure(documentId)
    },
    onSuccess: (state) => {
      if (session !== useAuthStore.getState().sessionScope) return
      if (state === null) {
        onDeleted(documentId)
        onClose()
        void client.invalidateQueries({ queryKey: ['private', 'my-documents'] })
        return
      }
      client.setQueryData(queryKey, { direct: false, state })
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
  const awaitingConfirmation = !complete && !needsRetry && counts.size === 1 && counts.has('Pending')
    && !request.data?.workflowComplete
  const waitingForExternalScope = request.data?.workflowComplete === true &&
    request.data.externalScopeComplete === false
  const external = request.data?.externalCopies ?? []
  const needsRecheck = external.length > 0 && request.data?.externalScopeComplete === false &&
    external.every(copy => copy.state === 'Confirmed' || copy.state === 'NotPresent')
  const statusLabel = complete
    ? 'done'
    : waitingForExternalScope ? 'externalPending' : awaitingDispute ? 'awaitingDispute' : needsRetry ? 'storageError' : held ? 'held' : retained ? 'retained' : 'ready'
  const showRetention = statusLabel === 'retained' && onlyRetained && counts.size === 1
  const loadStatus = () => {
    action.reset()
    void request.refetch()
  }

  const title = <span className="font-sans font-semibold">{t('request.erasure.open')}</span>
  const help = (
    <HelpTip label={t('request.erasure.helpTitle')}>{t('request.erasure.help')}</HelpTip>
  )
  const bodyClassName = 'h-[min(21rem,65dvh)]'
  if (!documentId) {
    const Icon = documentsLoading ? LoaderCircle : Files
    return (
      <Modal
        title={title}
        titleAddon={help}
        bodyClassName={bodyClassName}
        onClose={onClose}
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              {t('common:actions.close')}
            </button>
            {documentsError && (
              <button type="button" className="btn btn-primary" disabled={documentsLoading} onClick={onRefreshDocuments}>
                <RefreshCw size={16} aria-hidden />
                {t('retry')}
              </button>
            )}
          </>
        }
      >
        {documents.length ? (
          <section className="mt-4 flex h-[calc(100%-3.5rem)] flex-col gap-3">
            <h3 className="flex items-center gap-2 font-sans text-sm font-semibold">
              {t('request.erasure.choose')}
              <span className="bg-sunken text-fg-muted rounded-md px-2 py-0.5 text-xs">{matches.length}</span>
            </h3>
            {(documents.length > 5 || search) && (
              <label className="border-border-subtle compound-field focus-within:border-accent flex items-center gap-2 rounded-lg border px-3 py-2">
                <Search size={16} aria-hidden className="text-fg-muted" />
                <input type="search" value={search} onChange={event => setSearch(event.target.value)}
                  placeholder={t('request.erasure.search')} aria-label={t('request.erasure.search')}
                  className="min-w-0 flex-1 bg-transparent text-sm outline-none!" />
              </label>
            )}
            <ul className="border-border-subtle divide-border-subtle divide-y overflow-y-auto rounded-xl border">
              {matches.map(doc => (
                <li key={doc.id}>
                  <button type="button" onClick={() => setDocumentId(doc.id)}
                    className="group hover:bg-sunken focus-visible:bg-accent-soft flex w-full cursor-pointer items-center gap-3 p-3 text-left outline-none!">
                    <span className="bg-accent-soft text-accent-text grid size-10 shrink-0 place-items-center rounded-lg">
                      <FileText size={20} aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1 text-sm font-medium wrap-anywhere">{doc.title}</span>
                    <ChevronRight size={17} aria-hidden className="text-fg-muted group-hover:text-accent-text shrink-0" />
                  </button>
                </li>
              ))}
              {!matches.length && <li role="status" className="text-fg-muted p-5 text-center text-sm">{t('request.erasure.noMatches')}</li>}
            </ul>
            {documentsError && <p role="alert" className="text-danger text-sm">{t('request.erasure.documentsError')}</p>}
          </section>
        ) : (
        <div role="status" className="flex flex-col items-center gap-4 px-3 pt-8 pb-5 text-center">
          <span className="bg-accent-soft text-accent-text grid size-14 place-items-center rounded-xl">
            <Icon size={26} aria-hidden className={documentsLoading ? 'motion-safe:animate-spin' : ''} />
          </span>
          <p className="text-fg-strong font-semibold">
            {documentsLoading ? t('common:loading') : documentsError ? t('request.erasure.documentsError') : t('request.erasure.empty')}
          </p>
        </div>
        )}
      </Modal>
    )
  }

  return (
    <Modal
      title={title}
      titleAddon={help}
      bodyClassName={bodyClassName}
      preventClose={action.isPending}
      onClose={onClose}
      footer={documentId && (
        <>
          <button type="button" className="btn btn-secondary outline-none! focus-visible:underline" disabled={action.isPending} onClick={onClose}>
            {direct || awaitingConfirmation ? t('common:actions.cancel') : t('common:actions.close')}
          </button>
          {request.isError || action.isError ? (
            <button type="button" className="btn btn-primary" disabled={request.isFetching} onClick={loadStatus}>
              <RefreshCw size={16} aria-hidden />
              {t('retry')}
            </button>
          ) : request.isSuccess && !manual && !complete && !awaitingDispute && !onlyRetained && !waitingForExternalScope && (
            <button
              type="button"
              className="btn btn-primary outline-none! focus-visible:underline"
              disabled={request.isFetching || action.isPending}
              onClick={() => action.mutate(direct ? 'personal' : request.data ? 'process' : 'submit')}
            >
              {!direct && !request.data && <Send size={16} aria-hidden />}
              {action.isPending ? t('common:loading') : t(
                direct ? 'request.erasure.confirmDelete' : request.data ? (needsRetry ? 'request.erasure.retry' : 'request.erasure.confirmDelete') : 'request.erasure.submit'
              )}
            </button>
          )}
        </>
      )}
    >
      <div className="mt-4 space-y-3">
        <div className="border-border-subtle flex items-center gap-3 rounded-xl border p-3">
          <span className="bg-accent-soft text-accent-text grid size-10 shrink-0 place-items-center rounded-lg">
            <FileText size={20} aria-hidden />
          </span>
          <span className="min-w-0 flex-1 text-sm font-semibold wrap-anywhere">{selected?.title || t('request.erasure.document')}</span>
          <button type="button" disabled={action.isPending} onClick={() => {
            action.reset()
            setDocumentId('')
          }} className="text-accent-text flex shrink-0 cursor-pointer items-center gap-1 rounded-md p-2 text-sm font-medium action-compact ">
            <ArrowLeft size={15} aria-hidden />
            {t('request.erasure.change')}
          </button>
        </div>
        {documentsError && (
          <div role="alert" className="text-danger flex flex-wrap items-center gap-2 text-sm">
            {t('request.erasure.documentsError')}
            <button type="button" className="btn btn-secondary" onClick={onRefreshDocuments}>{t('retry')}</button>
          </div>
        )}
        {request.isPending && (
          <div role="status" aria-label={t('common:loading')} className="bg-sunken space-y-3 rounded-xl p-4">
            <div className="bg-border h-4 w-1/3 rounded" />
            <div className="bg-border h-3 w-5/6 rounded" />
          </div>
        )}
        {request.isError && <p role="alert" className="text-danger text-sm">{t('request.erasure.loadError')}</p>}
        {request.isSuccess && request.data === null && (
          <div role="status" className="bg-sunken space-y-2 rounded-xl p-4 text-sm">
            <p className="text-fg-strong flex items-center gap-2 font-semibold">
              <ShieldCheck size={18} aria-hidden className="text-accent-text" />
              {t(direct ? 'request.erasure.personalTitle' : 'request.erasure.beforeSubmit')}
            </p>
            <p className="text-fg-muted leading-relaxed">{t(direct ? 'request.erasure.personalHint' : 'request.erasure.none')}</p>
          </div>
        )}
        {request.data && !request.isError && (
          <div role="status" className={statusLabel === 'externalPending'
            ? 'border-border-subtle space-y-3 rounded-xl border p-4 text-sm'
            : showRetention
            ? 'bg-accent-soft space-y-3 rounded-xl p-4 text-sm'
            : 'border-border-subtle bg-sunken space-y-2 rounded-lg border p-3 text-sm'}>
            {statusLabel === 'externalPending' ? (
              <ol>
                <li className="text-success relative flex items-center gap-3 pb-5 font-medium">
                  <CircleCheck size={20} aria-hidden className="shrink-0" />
                  <span aria-hidden className="bg-border absolute bottom-1 left-[10px] h-3 w-px" />
                  {t('request.erasure.caseRemoved')}
                </li>
                <li className="flex items-start gap-3">
                  <Info size={20} aria-hidden className="text-accent-text mt-0.5 shrink-0" />
                  <div>
                    <p className="text-fg-strong text-base font-semibold">{t('request.erasure.externalPending')}</p>
                    <p className="text-fg mt-1 leading-relaxed">{t('request.erasure.externalNext')}</p>
                  </div>
                </li>
              </ol>
            ) : showRetention ? (
              <>
                <div className="flex items-center gap-2">
                  <LockKeyhole size={19} aria-hidden className="text-accent-text shrink-0" />
                  <h3 className="text-fg-strong font-sans text-base font-semibold">{t('request.erasure.retentionTitle')}</h3>
                </div>
                <p className="text-fg leading-relaxed">{t('request.erasure.retentionReason')}</p>
                <p className="border-accent-text/15 text-fg-muted flex items-start gap-2 border-t pt-3 text-xs leading-relaxed">
                  <Clock3 size={15} aria-hidden className="mt-0.5 shrink-0" />
                  {t('request.erasure.retentionNext')}
                </p>
              </>
            ) : awaitingConfirmation ? (
              <>
                <p className="text-fg-strong flex items-center gap-2 font-semibold">
                  <ShieldCheck size={18} aria-hidden className="text-accent-text" />
                  {t('request.erasure.confirmTitle')}
                </p>
                <p className="text-fg-muted leading-relaxed">
                  {t('request.erasure.confirmHint')}
                </p>
              </>
            ) : (
            <>
            <p className={complete ? 'text-success font-medium' : needsRetry || held || awaitingDispute || retained ? 'text-warning font-medium' : 'text-fg-strong'}>
              {t(`request.erasure.${statusLabel}`)}
            </p>
            {needsRetry && held && <p className="text-warning">{t('request.erasure.held')}</p>}
            {!waitingForExternalScope && !complete && <ul className="text-fg-muted flex flex-wrap gap-x-4 gap-y-1">
              {statuses.filter((status) => counts.has(status)).map((status) => (
                <li key={status}>{t(`request.erasure.status.${status}`, { count: counts.get(status) })}</li>
              ))}
            </ul>}
            </>
            )}
            {needsRecheck ? <p className="text-warning">{t('request.erasure.recheck')}</p> :
              !complete && external.length > 0 && (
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
        {action.isError && <Toast message={{ tone: 'error', text: t(action.error instanceof ApiError && action.error.status === 409
              ? 'request.erasure.conflict'
              : 'request.erasure.actionError') }} onDone={() => action.reset()} />}
      </div>
    </Modal>
  )
}
