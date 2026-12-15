import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/actions/button'
import { api } from '@/lib/api-client'
import { downloadCaseAttachment, downloadSourceFile } from '@/features/review-case/api/reviewCaseApi'
import type { EvidenceKind } from '@/features/review-case/components/DisputePreviewForm'
import { DisputeRedactedImage } from './DisputeRedactedImage'

type Reason = 'CHECK_ORIGINAL' | 'CHECK_SIGNATURE' | 'CHECK_AMOUNT'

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
  preview?: { kind: EvidenceKind; amount?: number; page?: number }
  requestId?: string
  reasonCode?: Reason
  originalExpiresAt?: string
  canOpenOriginal: boolean
  canApprove: boolean
  canRevoke: boolean
}

interface DisputeFilesView {
  assignedToMe: boolean
  canClaim: boolean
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
  const [reason, setReason] = useState<Reason>('CHECK_ORIGINAL')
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
      {view && !view.assignedToMe && view.files.length === 0 && (
        <p>{t('disputeFiles.unassigned')}</p>
      )}
      {view?.assignedToMe && (
        <label className="flex flex-wrap items-center gap-2">
          {t('disputeFiles.reasonLabel')}
          <select className="rounded-control border p-2" value={reason} onChange={(event) => setReason(event.target.value as Reason)}>
            {(['CHECK_ORIGINAL', 'CHECK_SIGNATURE', 'CHECK_AMOUNT'] as const).map((option) => (
              <option key={option} value={option}>{t(`disputeFiles.reasons.${option}`)}</option>
            ))}
          </select>
        </label>
      )}
      {view?.files.map((file) => {
        const requestId = file.requestId
        const expiry = file.originalExpiresAt ? new Date(file.originalExpiresAt) : null
        return (
          <article key={file.fileId} className="space-y-2 border-t pt-3">
            <h3 className="font-medium">
              {t(file.source ? 'disputeFiles.source' : 'disputeFiles.attachment')} · {file.fileId.slice(0, 8)}
            </h3>
            {file.preview ? (
              <p>{t('disputeFiles.preview')}: {t(`disputeFiles.kinds.${file.preview.kind}`)}
                {file.preview.page != null && ` · ${t('disputeFiles.page', { value: file.preview.page })}`}
                {file.preview.amount != null && ` · ${new Intl.NumberFormat(i18n.language).format(file.preview.amount)} ₫`}
              </p>
            ) : view.assignedToMe && <p>{t('disputeFiles.noPreview')}</p>}
            {view.assignedToMe && <DisputeRedactedImage path={`${base}/${file.fileId}/image-preview`} viewer={userId} />}
            {file.reasonCode && <p>{t(`disputeFiles.reasons.${file.reasonCode}`)}</p>}
            {file.canOpenOriginal && expiry && <p>{t('disputeFiles.expires', { value: date.format(expiry) })}</p>}
            <div className="flex flex-wrap gap-2">
              {file.canApprove && requestId && (
                <Button disabled={busy} onClick={() => update.mutate({
                  path: `${file.fileId}/decision`, body: { requestId, revoke: false },
                })}>{t('disputeFiles.approve')}</Button>
              )}
              {view.assignedToMe && (!requestId || (expiry != null && expiry.getTime() <= Date.now())) && (
                <Button disabled={busy} onClick={() => update.mutate({
                  path: `${file.fileId}/request`, body: { reason },
                })}>{t('disputeFiles.request')}</Button>
              )}
              {file.canOpenOriginal && expiry && expiry.getTime() > Date.now() && (
                <Button disabled={busy} onClick={() => download.mutate(file)}>{t('disputeFiles.download')}</Button>
              )}
              {file.canRevoke && requestId && (
                <Button disabled={busy} variant="outline" onClick={() => update.mutate({
                  path: `${file.fileId}/decision`, body: { requestId, revoke: true },
                })}>{t('disputeFiles.revoke')}</Button>
              )}
            </div>
          </article>
        )
      })}
    </section>
  )
}
