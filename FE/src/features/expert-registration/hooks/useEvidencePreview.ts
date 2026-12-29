import { createContext, useContext, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { applicationApi } from '../api/applicationApi'
import type { EvidenceFile } from '../types'
import type { RegistrationMessage } from '../types/messages'

export const RegistrationErrorContext = createContext<
  ((message: RegistrationMessage | null) => void) | null
>(null)

export function useEvidencePreview() {
  const reportError = useContext(RegistrationErrorContext)
  const { t } = useTranslation('expertRegistration')
  const pending = useRef(false)
  const [openingId, setOpeningId] = useState<string | null>(null)
  const [fileError, setFileError] = useState<{
    id: string
    message: string
  } | null>(null)

  async function openFile(file: EvidenceFile) {
    if (!file.id || file.uploading || pending.current) return
    setFileError(null)
    reportError?.(null)
    function fail(key: 'files.popupBlocked' | 'files.openError') {
      if (reportError) reportError({ key })
      else setFileError({ id: file.id, message: t(key) })
    }
    if (file.sourceUrl && /^https?:\/\//i.test(file.sourceUrl)) {
      window.open(file.sourceUrl, '_blank', 'noopener,noreferrer')
      return
    }

    const preview = window.open('about:blank', '_blank')
    if (!preview) {
      fail('files.popupBlocked')
      return
    }
    preview.opener = null
    preview.document.title = file.name
    preview.document.body.textContent = t('files.opening')
    pending.current = true
    setOpeningId(file.id)
    try {
      const blob = file.identityKind
        ? await applicationApi.identityFile(file.identityKind)
        : await applicationApi.file(file.id)
      if (!preview.closed) {
        const url = URL.createObjectURL(blob)
        preview.location.replace(url)
        window.setTimeout(() => URL.revokeObjectURL(url), 300_000)
      }
    } catch {
      preview.close()
      fail('files.openError')
    } finally {
      pending.current = false
      setOpeningId(null)
    }
  }

  return { fileError, openingId, openFile }
}
