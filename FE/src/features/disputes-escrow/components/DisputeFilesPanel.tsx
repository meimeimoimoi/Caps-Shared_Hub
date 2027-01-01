import { DisclosureCard } from '@/components/ui/layout/disclosure-card'
import { FolderOpen, Download, FileKey2, Undo2, Clock3, FileText, LoaderCircle, Hand } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/actions/button'
import { api } from '@/lib/api-client'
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
  const state = useQuery({
    queryKey: key,
    queryFn: ({ signal }) =>
      api.get<{ data: DisputeFilesView }>(base, { signal }).then((response) => response.data),
    enabled: !!userId,
  })
  const update = useMutation({
    mutationFn: ({ path, body }: { path: string; body: object }) => api.post(`${base}/${path}`, body),
    onSettled: async (_, __, variables) => {
      await qc.invalidateQueries({ queryKey: key })
      if (variables.path === 'assignment') onAssignmentChange()
    },
  })
  const download = useMutation({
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
    <DisclosureCard title={t('disputeFiles.title')} icon={FolderOpen} help={t('disputeFiles.accessHelp')} expanded>
      <div className="@container flex flex-wrap items-center justify-end gap-4 text-sm">
        {(view?.canClaim || view?.assignedToMe) && (
          <div className="flex w-full flex-col gap-2 @sm:w-auto @sm:flex-row">
            <Button
              variant={view.assignedToMe ? 'outline' : 'default'}
              className={view.assignedToMe ? 'action-hover border-border' : ''}
              disabled={busy}
              aria-busy={update.isPending && update.variables.path === 'assignment'}
              onClick={() => update.mutate({ path: 'assignment', body: { release: view.assignedToMe } })}
            >
              {update.isPending && update.variables.path === 'assignment' ? (
                <LoaderCircle size={16} className="animate-spin" aria-hidden />
              ) : view.assignedToMe ? (
                <Undo2 size={16} aria-hidden />
              ) : (
                <Hand size={16} aria-hidden />
              )}
              {t(view.assignedToMe ? 'disputeFiles.release' : 'disputeFiles.claim')}
            </Button>
            {view.assignedToMe && !unlocked && (
              <Button
                disabled={busy}
                aria-busy={update.isPending && update.variables.path === 'unlock'}
                onClick={() => update.mutate({ path: 'unlock', body: {} })}
              >
                {update.isPending && update.variables.path === 'unlock' ? (
                  <LoaderCircle size={16} className="animate-spin" aria-hidden />
                ) : (
                  <FileKey2 size={16} aria-hidden />
                )}
                {t('disputeFiles.unlock')}
              </Button>
            )}
          </div>
        )}
      </div>
      {state.isLoading && <p role="status">{t('disputeFiles.loading')}</p>}
      {(state.isError || update.isError || download.isError) && (
        <p role="alert" className="text-danger">{t('disputeFiles.error')}</p>
      )}
      {view && !view.assignedToMe && <p>{t('disputeFiles.unassigned')}</p>}
      {unlocked && expiresAt && (
        <>
          <p role="status" className="bg-info-soft text-info flex items-center gap-2 rounded-lg px-3 py-2">
            <Clock3 size={16} className="shrink-0" aria-hidden />
            {t('disputeFiles.expires', { value: date.format(new Date(expiresAt)) })}
          </p>
          {view?.files.length === 0 && <p className="text-fg-muted">{t('disputeFiles.empty')}</p>}
          {view?.files.map((file) => (
            <article key={file.fileId} className="flex flex-wrap items-center justify-between gap-2 border-border-subtle border-t pt-3">
              <h3 className="flex flex-wrap items-center gap-2 font-medium">
                <FileText size={16} className="text-accent-text" aria-hidden />
                {t(file.source ? 'disputeFiles.source' : 'disputeFiles.attachment')}
                <span className="text-fg-muted font-mono text-xs">{file.fileId.slice(0, 8)}</span>
              </h3>
              <Button variant="action" disabled={busy} onClick={() => download.mutate(file)}>
                <Download size={16} aria-hidden />
                {t('disputeFiles.download')}
              </Button>
            </article>
          ))}
        </>
      )}
    </DisclosureCard>
  )
}
