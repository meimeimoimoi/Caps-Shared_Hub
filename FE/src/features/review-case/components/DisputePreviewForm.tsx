import { useState, type FormEvent } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/actions/button'
import { api } from '@/lib/api-client'
import { listCaseAttachments } from '../api/reviewCaseApi'
import { DisputeImageCrop } from './DisputeImageCrop'

const kinds = ['PAYROLL', 'TAX', 'STATEMENT', 'IDENTITY'] as const
export type EvidenceKind = typeof kinds[number]

export function DisputePreviewForm({ caseId, sourceId }: { caseId: string; sourceId: string }) {
  const { t } = useTranslation('admin')
  const [fileId, setFileId] = useState(sourceId)
  const [kind, setKind] = useState<EvidenceKind>('TAX')
  const [page, setPage] = useState('')
  const [amount, setAmount] = useState('')
  const attachments = useQuery({
    queryKey: ['dispute-preview-attachments', caseId],
    queryFn: ({ signal }) => listCaseAttachments(caseId, 'party', signal),
  })
  const save = useMutation({
    mutationFn: () => api.put<void>(`/api/v1/review-cases/${caseId}/dispute/files/${fileId}/preview`, {
      kind,
      page: page === '' ? null : Number(page),
      amount: amount === '' || kind === 'IDENTITY' ? null : Number(amount),
    }),
  })
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    save.mutate()
  }
  return (
    <section className="paper space-y-3 p-5">
    <form onSubmit={submit} className="space-y-3">
      <h2 className="font-semibold">{t('disputeFiles.preview')}</h2>
      <label className="grid gap-1">{t('disputeFiles.fileLabel')}
        <select className="rounded-control border p-2" value={fileId} onChange={(event) => setFileId(event.target.value)}>
          <option value={sourceId}>{t('disputeFiles.source')}</option>
          {attachments.data?.map((file) => <option key={file.id} value={file.id}>{file.fileName}</option>)}
        </select>
      </label>
      <label className="grid gap-1">{t('disputeFiles.kindLabel')}
        <select className="rounded-control border p-2" value={kind} onChange={(event) => setKind(event.target.value as EvidenceKind)}>
          {kinds.map((option) => <option key={option} value={option}>{t(`disputeFiles.kinds.${option}`)}</option>)}
        </select>
      </label>
      <label className="grid gap-1">{t('disputeFiles.pageLabel')}
        <input className="rounded-control border p-2" type="number" min="1" max="1000" value={page} onChange={(event) => setPage(event.target.value)} />
      </label>
      {kind !== 'IDENTITY' && (
        <label className="grid gap-1">{t('disputeFiles.amountLabel')}
          <input className="rounded-control border p-2" type="number" min="0" max="999999999999" value={amount} onChange={(event) => setAmount(event.target.value)} />
        </label>
      )}
      <Button type="submit" disabled={save.isPending}>{t('disputeFiles.save')}</Button>
      {save.isSuccess && <p role="status">{t('disputeFiles.saved')}</p>}
      {(attachments.isError || save.isError) && <p role="alert">{t('disputeFiles.error')}</p>}
    </form>
    <DisputeImageCrop key={fileId} caseId={caseId} fileId={fileId} />
    </section>
  )
}
