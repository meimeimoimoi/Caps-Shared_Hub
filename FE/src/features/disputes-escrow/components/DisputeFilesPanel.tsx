import { Toast } from '@/components/ui/feedback/toast'
import { DisclosureCard } from '@/components/ui/layout/disclosure-card'
import { FolderOpen, Download, FileKey2, Undo2, Clock3, CircleCheck, FileText, LoaderCircle, Hand } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/actions/button'
import { api } from '@/lib/api-client'
import { reviewCaseKeys } from '@/features/review-case/hooks/useReviewCases'
import { downloadCaseAttachment, downloadSourceFile } from '@/features/review-case/api/reviewCaseApi'
const extensions: Partial<Record<string, string>> = {
  'application/pdf': '.pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'image/jpeg': '.jpg',
  'image/png': '.png',
}

interface DisputeFile {
  fileId: string
  source: boolean
}

interface DisputeFilesView {
  assignedToMe: boolean
  canClaim: boolean
  originalsUnlockedUntil: string | null
  files: DisputeFile[]
}

export function DisputeFilesPanel({
  caseId,
  userId,
  onAssignmentChange,
}: {
  caseId: string
  userId?: string
  onAssignmentChange: () => void
}) {
  const { t, i18n } = useTranslation('admin')
  const qc = useQueryClient()
  const key = ['staff-dispute-files', userId, caseId] as const
  const base = `/api/v1/admin/review-cases/${caseId}/dispute/files`
  const [expiredAt, setExpiredAt] = useState<string>()
  const [actionError, setActionError] = useState<'downloadError' | 'unlockError' | 'claimError' | 'releaseError' | null>(null)
  const state = useQuery({
    queryKey: key,
    queryFn: ({ signal }) =>
      api.get<{ data: DisputeFilesView }>(base, { signal }).then((response) => response.data),
    enabled: !!userId,
  })
  const update = useMutation({
    mutationFn: ({ path, body }: { path: string; body: { release?: boolean } }) => api.post(`${base}/${path}`, body),
    onMutate: () => setActionError(null),
    onError: (_, { path, body }) => {
      setActionError(path === 'unlock' ? 'unlockError' : body.release ? 'releaseError' : 'claimError')
    },
    onSettled: async (_, __, variables) => {
      await qc.invalidateQueries({ queryKey: key })
      if (variables.path === 'assignment') onAssignmentChange()
    },
  })
  const download = useMutation({
    onMutate: () => setActionError(null),
    onError: () => setActionError('downloadError'),
    mutationFn: async (file: DisputeFile) => {
      const contents = file.source
        ? await downloadSourceFile(caseId, 'admin')
        : await downloadCaseAttachment(caseId, file.fileId, 'admin')
      const url = URL.createObjectURL(contents)
      const link = document.createElement('a')
      link.href = url
      link.download = `dispute-${file.fileId.slice(0, 8)}${extensions[contents.type] ?? ''}`
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    },
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
    onSuccess: () => qc.invalidateQueries({
      queryKey: reviewCaseKeys.evidence(caseId, 'admin'),
      exact: true,
    }),
  })
  const view = state.isSuccess ? state.data : undefined
  const expiresAt = view?.originalsUnlockedUntil ?? null
  const unlocked = expiresAt != null && expiresAt !== expiredAt && Date.parse(expiresAt) > Date.now()
  useEffect(() => {
    if (!expiresAt) return
    const timer = window.setTimeout(() => setExpiredAt(expiresAt), Math.max(0, Date.parse(expiresAt) - Date.now()))
    return () => window.clearTimeout(timer)
  }, [expiresAt])
  const busy = update.isPending || download.isPending
  const date = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'short', timeStyle: 'short' })
  return (
    <DisclosureCard neutral title={t('disputeFiles.title')} icon={FolderOpen} help={t('disputeFiles.accessHelp')} expanded>
      {state.isLoading && <p role="status">{t('disputeFiles.loading')}</p>}
      {actionError && <Toast message={{ tone: 'error', text: t(`disputeFiles.${actionError}`) }} onDone={() => setActionError(null)} />}
      {state.isError && (
        <div>
          <p role="alert" className="text-danger">{t('disputeFiles.loadError')}</p>
          <Button variant="outline" disabled={state.isFetching} onClick={() => void state.refetch()}>{t('disputeFiles.retry')}</Button>
        </div>
      )}
      {view && (
        <div className="@container space-y-3">
          <div className="bg-sunken flex flex-col gap-4 rounded-xl p-4">
            <div className="flex min-w-0 items-center gap-3">
              {unlocked ? (
                <Clock3 size={18} className="text-info shrink-0" aria-hidden />
              ) : (
                <FileKey2 size={18} className="text-fg-muted shrink-0" aria-hidden />
              )}
              <div className="min-w-0">
                <p className="font-semibold">
                  {t(unlocked ? 'disputeFiles.available' : view.assignedToMe ? 'disputeFiles.locked' : 'disputeFiles.unassigned')}
                </p>
                {unlocked && expiresAt && (
                  <p className="text-fg-muted mt-0.5 text-sm">
                    {t('disputeFiles.expires', { value: date.format(new Date(expiresAt)) })}
                  </p>
                )}
              </div>
            </div>
            {(view.canClaim || view.assignedToMe) && (
              <div className="flex flex-wrap gap-3 [&>button]:flex-1">
                {view.assignedToMe && !unlocked && (
                  <Button
                    variant="outline"
                    disabled={busy}
                    aria-busy={update.isPending && update.variables.path === 'unlock'}
                    onClick={() => update.mutate({ path: 'unlock', body: {} })}
                  >
                    <FileKey2 size={16} aria-hidden />
                    {t('disputeFiles.unlock')}
                  </Button>
                )}
                <Button
                  variant="outline"
                  disabled={busy}
                  aria-busy={update.isPending && update.variables.path === 'assignment'}
                  onClick={() => update.mutate({ path: 'assignment', body: { release: view.assignedToMe } })}
                >
                  {view.assignedToMe ? <Undo2 size={16} aria-hidden /> : <Hand size={16} aria-hidden />}
                  {t(view.assignedToMe ? 'disputeFiles.release' : 'disputeFiles.claim')}
                </Button>
              </div>
            )}
          </div>
          {unlocked && (view.files.length ? (
            <ul className="border-border-subtle divide-border-subtle divide-y overflow-hidden rounded-xl border">
              {view.files.map((file) => {
                const selected = download.variables?.fileId === file.fileId
                const downloading = selected && download.isPending
                return (
                  <li key={file.fileId} className="p-4">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="bg-sunken text-fg-muted grid size-10 shrink-0 place-items-center rounded-lg">
                        <FileText size={19} aria-hidden />
                      </span>
                      <h3 className="min-w-0 flex-1 font-semibold">
                        {t(file.source ? 'disputeFiles.source' : 'disputeFiles.attachment')}
                      </h3>
                      <Button variant="outline" disabled={busy} aria-busy={downloading} onClick={() => download.mutate(file)}>
                        {downloading ? (
                          <LoaderCircle size={16} className="animate-spin" aria-hidden />
                        ) : (
                          <Download size={16} aria-hidden />
                        )}
                        {t(downloading ? 'disputeFiles.downloading' : 'disputeFiles.download')}
                      </Button>
                    </div>
                    {selected && download.isSuccess && (
                      <p role="status" className="text-success mt-2 flex items-center gap-2 text-sm">
                        <CircleCheck size={16} aria-hidden />
                        {t('disputeFiles.downloadStarted')}
                      </p>
                    )}
                  </li>
                )
              })}
            </ul>
          ) : <p className="text-fg-muted">{t('disputeFiles.empty')}</p>)}
        </div>
      )}

    </DisclosureCard>
  )
}
