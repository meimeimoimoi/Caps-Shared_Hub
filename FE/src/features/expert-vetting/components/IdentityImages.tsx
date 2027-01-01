import { Toast } from '@/components/ui/feedback/toast'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Eye, FileImage, Loader2 } from 'lucide-react'
import { Modal } from '@/components/ui/feedback/modal'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { ApiError } from '@/lib/api-client'
import { getIdentityImage } from '../api/adminApi'
import type { IdentityImage } from '../types'

/** The viewer closes itself so an image is never left open on an unattended screen */
const VIEW_LIMIT_MS = 5 * 60_000

/** EV-01 identity images: viewed on screen only, never downloaded; each open is checked and logged by the server */
export function IdentityImages({
  applicationId,
  images,
}: {
  applicationId: string
  images: IdentityImage[]
}) {
  const { t } = useTranslation('admin')
  const [opening, setOpening] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [view, setView] = useState<{ url: string; label: string } | null>(null)

  useEffect(() => {
    if (!view) return
    const timer = window.setTimeout(() => setView(null), VIEW_LIMIT_MS)
    return () => {
      window.clearTimeout(timer)
      URL.revokeObjectURL(view.url)
    }
  }, [view])

  async function open(image: IdentityImage, label: string) {
    setOpening(image.id)
    setError(null)
    try {
      const blob = await getIdentityImage(applicationId, image.id)
      setView({ url: URL.createObjectURL(blob), label })
    } catch (e) {
      const code = e instanceof ApiError ? e.code : undefined
      setError(
        t(
          code === 'REVIEW_NOT_CLAIMED'
            ? 'identityReview.notClaimed'
            : code === 'IDENTITY_STORAGE_UNAVAILABLE'
              ? 'identityReview.unavailable'
              : 'identityReview.openError'
        )
      )
    } finally {
      setOpening(null)
    }
  }

  return (
    <section aria-labelledby="criterion-identity" className="mb-5">
      <div className="mb-2 flex items-center gap-1.5">
        <h4
          id="criterion-identity"
          className="text-text-strong text-sm font-medium"
        >
          {t('identityReview.title')}
        </h4>
        <HelpTip label={t('identityReview.title')}>
          {t('identityReview.help')}
        </HelpTip>
      </div>
      {images.length === 0 ? (
        <p className="text-text-muted text-sm">{t('identityReview.none')}</p>
      ) : (
        <ul className="space-y-2">
          {images.map((image) => {
            const label = t(`identityReview.kinds.${image.kind}`)
            return (
              <li
                key={image.id}
                className="border-border flex items-center gap-3 rounded-md border px-3 py-2 text-sm"
              >
                <FileImage
                  size={16}
                  aria-hidden="true"
                  className="text-text-muted shrink-0"
                />
                <span className="text-text-strong min-w-0 flex-1">{label}</span>
                <button
                  type="button"
                  disabled={opening !== null}
                  onClick={() => void open(image, label)}
                  className="text-text-strong action-hover inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 font-medium focus-visible:ring-2 focus-visible:ring-[var(--ui-border-strong)] disabled:opacity-40"
                >
                  {opening === image.id ? (
                    <Loader2
                      size={15}
                      aria-hidden="true"
                      className="animate-spin motion-reduce:animate-none"
                    />
                  ) : (
                    <Eye size={15} aria-hidden="true" />
                  )}
                  {t('identityReview.view')}
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {error && <Toast message={{ tone: 'error', text: error }} onDone={() => setError(null)} />}
      {view && (
        <Modal size="xl" title={view.label} onClose={() => setView(null)}>
          {/* No download link, no context menu or drag: the image is for this screen only */}
          <img
            src={view.url}
            alt={view.label}
            draggable={false}
            onContextMenu={(e) => e.preventDefault()}
            className="mx-auto max-h-[70vh] w-auto object-contain select-none"
          />
        </Modal>
      )}
    </section>
  )
}
