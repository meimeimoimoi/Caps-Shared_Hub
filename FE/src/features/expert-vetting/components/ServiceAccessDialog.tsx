import { Toast } from '@/components/ui/feedback/toast'
import { RequiredMark } from '@/components/ui/forms/required-mark'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Modal } from '@/components/ui/feedback/modal'
import { ApiError } from '@/lib/api-client'
import { i18n } from '@/lib/i18n'
import type { ServiceAccessAction } from '../types'

interface ServiceAccessDialogProps {
  action: ServiceAccessAction
  expertName: string
  serviceName?: string
  /** Rejects when the server refuses; the reason stays in the dialog next to the error */
  onConfirm: (note: string) => Promise<unknown> | void
  onClose: () => void
}

/**
 * The one confirmation for suspending or reinstating an expert's service, used by the
 * approval panel and the expert drawer: same scope wording, same note rule.
 */
export function ServiceAccessDialog({
  action,
  expertName,
  serviceName,
  onConfirm,
  onClose,
}: ServiceAccessDialogProps) {
  const { t } = useTranslation(['admin', 'common'])
  const [note, setNote] = useState('')
  const [tried, setTried] = useState(false)
  const [pending, setPending] = useState(false)
  const suspend = action === 'SUSPEND'
  const [error, setError] = useState<string | null>(null)
  // Both suspending and reopening keep the reason for the audit trail
  const noteMissing = !note.trim()
  const service = serviceName ?? t('serviceAccess.thisService')

  const confirm = async () => {
    setTried(true)
    if (noteMissing || pending) return
    setPending(true)
    setError(null)
    try {
      await onConfirm(note.trim())
      onClose()
    } catch (e) {
      // Stay open so the typed reason is not lost
      const code = e instanceof ApiError ? e.code : undefined
      const key = `competency.errors.${code}`
      setError(
        code && i18n.exists(key, { ns: 'admin' })
          ? (i18n.t(key as never, { ns: 'admin' }) as string)
          : t('common:states.actionFailed')
      )
    } finally {
      setPending(false)
    }
  }

  return (
    <Modal
      title={
        suspend
          ? t('serviceAccess.suspendTitle', { service })
          : t('serviceAccess.reinstateTitle', { service })
      }
      description={
        suspend
          ? t('serviceAccess.suspendBody', { name: expertName, service })
          : t('serviceAccess.reinstateBody', { name: expertName, service })
      }
      onClose={onClose}
      preventClose={pending}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            className="btn btn-press btn-secondary"
          >
            {t('common:actions.cancel')}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => void confirm()}
            className={`btn btn-press ${suspend ? 'btn-danger' : 'btn-primary'}`}
          >
            {suspend
              ? t('serviceAccess.confirmSuspend')
              : t('serviceAccess.confirmReinstate')}
          </button>
        </>
      }
    >
      <label className="mt-4 flex flex-col gap-2 text-sm font-semibold">
        <span>{suspend
          ? t('serviceAccess.noteRequired')
          : t('serviceAccess.reinstateNoteRequired')}<RequiredMark /></span>
        <textarea
          aria-required="true"
          rows={3}
          maxLength={2000}
          autoFocus
          value={note}
          aria-invalid={tried && noteMissing}
          aria-describedby={tried && noteMissing ? 'access-note-error' : undefined}
          onChange={(e) => setNote(e.target.value)}
          className="border-border-control rounded-control shadow-control bg-paper aria-[invalid=true]:border-danger resize-y border px-3 py-2 text-base font-normal"
        />
        {tried && noteMissing && (
          <span id="access-note-error" className="text-danger font-normal">
            {suspend
              ? t('serviceAccess.noteMissing')
              : t('serviceAccess.reinstateNoteMissing')}
          </span>
        )}
      </label>
      {error && <Toast message={{ tone: 'error', text: error }} onDone={() => setError(null)} />}
    </Modal>
  )
}
