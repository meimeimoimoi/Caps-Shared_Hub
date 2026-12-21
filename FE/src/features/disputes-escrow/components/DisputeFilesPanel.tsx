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
    refetchInterval: 5_000,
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
    <section className="paper space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">{t('disputeFiles.title')}</h2>
        {(view?.canClaim || view?.assignedToMe) && (
          <Button
            disabled={busy}
            onClick={() => update.mutate({ path: 'assignment', body: { release: view.assignedToMe } })}
          >
            {t(view.assignedToMe ? 'disputeFiles.release' : 'disputeFiles.claim')}
          </Button>
        )}
      </div>
      {state.isLoading && <p role="status">{t('disputeFiles.loading')}</p>}
      {(state.isError || update.isError || download.isError) && (
        <p role="alert" className="text-danger">{t('disputeFiles.error')}</p>
      )}
      {view && !view.assignedToMe && <p>{t('disputeFiles.unassigned')}</p>}
      {view?.assignedToMe && !unlocked && (
        <Button disabled={busy} onClick={() => update.mutate({ path: 'unlock', body: {} })}>
          {t('disputeFiles.unlock')}
        </Button>
      )}
      {unlocked && expiresAt && (
        <>
          <p>{t('disputeFiles.expires', { value: date.format(new Date(expiresAt)) })}</p>
          {view?.files.map((file) => (
            <article key={file.fileId} className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
              <h3 className="font-medium">
                {t(file.source ? 'disputeFiles.source' : 'disputeFiles.attachment')} · {file.fileId.slice(0, 8)}
              </h3>
              <Button disabled={busy} onClick={() => download.mutate(file)}>
                {t('disputeFiles.download')}
              </Button>
            </article>
          ))}
        </>
      )}
    </section>
  )
}
