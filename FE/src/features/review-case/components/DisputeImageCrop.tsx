import { useEffect, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/actions/button'
import { api, apiClient } from '@/lib/api-client'

const initial = { left: 25, top: 25, right: 75, bottom: 75 }
const fields = ['left', 'top', 'right', 'bottom'] as const

export function DisputeImageCrop({ caseId, fileId }: { caseId: string; fileId: string }) {
  const { t } = useTranslation('admin')
  const [page, setPage] = useState(1)
  const [selection, setSelection] = useState(initial)
  const [showPage, setShowPage] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const [url, setUrl] = useState<string>()
  const path = `/api/v1/review-cases/${caseId}/dispute/files/${fileId}`
  const raster = useQuery({
    queryKey: ['dispute-owner-page', caseId, fileId, page],
    queryFn: ({ signal }) =>
      apiClient.get<Blob>(`${path}/preview-page`, { params: { page }, responseType: 'blob', signal }).then((r) => r.data),
    enabled: showPage && page >= 1 && page <= 1000,
    gcTime: 0,
  })
  useEffect(() => {
    if (!showPage || !raster.data || raster.isError) return
    const objectUrl = URL.createObjectURL(raster.data)
    setUrl(objectUrl)
    return () => {
      URL.revokeObjectURL(objectUrl)
      setUrl(undefined)
    }
  }, [showPage, raster.data, raster.isError])
  const { left, top, right, bottom } = selection
  const canShare = raster.isSuccess && !!url && confirmed && right > left && bottom > top
    && !(left === 0 && top === 0 && right === 100 && bottom === 100)
  const publish = useMutation({
    mutationFn: () => api.put<void>(`${path}/image-preview`, {
      page,
      region: { left: left * 10, top: top * 10, right: right * 10, bottom: bottom * 10 },
    }),
    onSuccess: () => setConfirmed(false),
  })
  return (
    <section className="space-y-3 border-t pt-3">
      <h3 className="font-medium">{t('disputeImage.title')}</h3>
      <label className="flex items-center gap-2">
        {t('disputeImage.page')}
        <input className="w-24 rounded-control border p-2" type="number" min={1} max={1000} value={page}
          onChange={(e) => { setPage(e.target.valueAsNumber || 1); setShowPage(false); setConfirmed(false); publish.reset() }} />
      </label>
      <Button type="button" variant="outline" disabled={raster.isFetching || publish.isPending}
        onClick={() => setShowPage(!showPage)}>
        {t(showPage ? 'disputeImage.hide' : 'disputeImage.load')}
      </Button>
      {showPage && raster.isSuccess && url && (
        <>
          <div className="relative w-fit max-w-full overflow-hidden border">
            <img src={url} className="block max-w-full" alt={t('disputeImage.ownerPage')} />
            <span aria-hidden="true" className="pointer-events-none absolute border-2 border-white"
              style={{ inset: `${top}% ${100 - right}% ${100 - bottom}% ${left}%`,
                boxShadow: '0 0 0 1000px rgba(0,0,0,0.75)' }} />
          </div>
          <div className="grid gap-2 sm:grid-cols-4">
            {fields.map((field) => (
              <label key={field} className="grid gap-1">
                {t(`disputeImage.bounds.${field}`)}
                <input type="number" min={0} max={100} value={selection[field]} className="min-w-0 rounded-control border p-2"
                  onChange={(e) => {
                    const value = Math.min(100, Math.max(0, Math.trunc(e.target.valueAsNumber || 0)))
                    setSelection((previous) => ({ ...previous, [field]: value }))
                    setConfirmed(false)
                    publish.reset()
                  }} />
              </label>
            ))}
          </div>
          <label className="flex gap-2">
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
            {t('disputeImage.confirm')}
          </label>
          <Button type="button" disabled={!canShare || publish.isPending} onClick={() => publish.mutate()}>
            {t('disputeImage.publish')}
          </Button>
        </>
      )}
      {publish.isSuccess && <p role="status">{t('disputeImage.published')}</p>}
      {((showPage && raster.isError) || publish.isError) && <p role="alert">{t('disputeImage.error')}</p>}
    </section>
  )
}
