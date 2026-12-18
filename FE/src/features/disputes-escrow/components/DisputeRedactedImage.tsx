import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/actions/button'
import { apiClient } from '@/lib/api-client'

export function DisputeRedactedImage({ path, viewer }: { path: string; viewer?: string }) {
  const { t } = useTranslation('admin')
  const [open, setOpen] = useState(false)
  const [url, setUrl] = useState<string>()
  const image = useQuery({
    queryKey: ['dispute-redacted-image', path, viewer],
    enabled: open && !!viewer,
    queryFn: ({ signal }) =>
      apiClient.get<Blob>(path, { responseType: 'blob', signal }).then((r) => r.data),
    retry: false,
    gcTime: 0,
  })
  useEffect(() => {
    if (!open || image.isError || !image.data) return
    const objectUrl = URL.createObjectURL(image.data)
    setUrl(objectUrl)
    return () => {
      URL.revokeObjectURL(objectUrl)
      setUrl(undefined)
    }
  }, [open, image.data, image.isError])
  return (
    <div className="space-y-2">
      <Button type="button" variant="outline" onClick={() => {
        if (!open && image.dataUpdatedAt) void image.refetch()
        setOpen(!open)
      }}>
        {t(open ? 'disputeImage.hide' : 'disputeImage.staffOpen')}
      </Button>
      {open && image.isSuccess && url && <img src={url} alt={t('disputeImage.title')} className="max-w-full border" />}
      {open && image.isError && <p role="status">{t('disputeImage.unavailable')}</p>}
    </div>
  )
}
