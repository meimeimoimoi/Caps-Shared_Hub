import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { ApiError } from '@/lib/api-client'
import { useFormatters } from '@/hooks/useFormatters'
import { eligibilityCriterionKey, labels } from '../constants'
import type { Stage } from '../types'
import type { RegistrationMessage } from '../types/messages'
import {
  applicationApi,
  stageOf,
  SUPPLEMENT_CODE,
  type ApplicationStatus,
  type ExpertApplication,
} from '../api/applicationApi'

export { eligibilityCriterionKey } from '../constants'

/** Maps API errors to the shared i18n messages of the expert registration page */
export function messageFor(e: unknown): RegistrationMessage {
  if (e instanceof ApiError) {
    if (e.status === 429) return { key: 'messages.tooManyRequests' }
    if (e.code === 'IDENTITY_STORAGE_UNAVAILABLE')
      return { key: 'identity.storageUnavailable' }
    if (e.status == null) return { key: 'messages.unavailable' }
    if (e.code === 'FILE_SCAN_UNAVAILABLE')
      return { key: 'messages.scanUnavailable' }
    if (e.status >= 500) return { key: 'messages.serverFailed' }
    switch (e.code) {
      case 'EMAIL_DISPOSABLE':
        return { key: 'messages.emailDisposable' }
      case 'EMAIL_DOMAIN_INVALID':
        return { key: 'messages.emailDomain' }
      case 'EMAIL_NOT_VERIFIED':
        return { key: 'messages.verifyBeforeSubmit' }
      case 'APPLICATION_INCOMPLETE':
        return { key: 'messages.incomplete' }
      case 'EXPERIENCE_BELOW_MINIMUM':
        // The profile step shows the minimum from the policy next to the field
        return { key: 'messages.experienceBelowMinimum' }
      case 'APPLICATION_LOCKED':
        return { key: 'messages.locked' }
      case 'MATERIAL_CHANGE_REQUIRED':
        // The review step's warning names the criteria (from changesRequired), so the message stays general
        return { key: 'messages.materialChange' }
      case 'ALREADY_ELIGIBLE':
        return { key: 'messages.alreadyEligible' }
      case 'DISPUTE_ADMIN_CANNOT_TAKE_PART':
        return { key: 'messages.disputeAdmin' }
      case 'REAPPLY_TOO_EARLY':
        return { key: 'gate1.reapplyTooEarly' }
      case 'EVIDENCE_INVALID_TYPE':
        return { key: 'validation.fileFormat' }
      case 'EVIDENCE_TOO_LARGE':
        return { key: 'validation.fileSize' }
      case 'CV_LIMIT':
        return { key: 'validation.singleCv' }
      case 'CV_CHANGED':
        return { key: 'validation.cvChanged' }
      case 'EVIDENCE_DUPLICATE':
        return { key: 'validation.duplicateCv' }
      case 'EVIDENCE_LOCKED':
        return { key: 'identity.locked' }
      case 'EVIDENCE_LIMIT':
        return { key: 'messages.fileLimit' }
      case 'IDENTITY_MIXED':
        return { key: 'identity.mixed' }
      case 'IDENTITY_INVALID_TYPE':
        return { key: 'identity.invalidType' }
      case 'IDENTITY_TOO_LARGE':
        return { key: 'identity.tooLarge' }
      case 'RESIDENCE_NOT_REQUESTED':
        return { key: 'identity.residenceNotRequested' }
      case 'IDENTITY_STORE_ONLY':
        return { key: 'identity.storeOnly' }
      case 'INVALID_PHONE':
        return { key: 'messages.invalidPhone' }
      case 'STAFF_CANNOT_APPLY':
        return { key: 'messages.staffCannotApply' }
      case 'APPLICANT_HAS_OPEN_CASES':
        return { key: 'messages.openCases' }
      case 'OPEN_CASES_UNAVAILABLE':
        return { key: 'messages.openCasesUnavailable' }
    }
  }
  return { key: 'messages.failed' }
}

const STATUS_LABEL: Record<ApplicationStatus, Stage> = {
  DRAFT: 'screening',
  SUBMITTED: 'eligibility',
  AI_SCREENING: 'eligibility',
  NEED_MORE_INFORMATION: 'additional',
  NOT_ELIGIBLE: 'ineligible',
  ELIGIBLE: 'eligible',
  CAPABILITY_REVIEW: 'competency',
  APPROVED: 'approved',
  REJECTED: 'failed',
}

export interface UseApplicationLifecycleProps {
  application: ExpertApplication | null
  setApplication: (app: ExpertApplication) => void
}

export function useApplicationLifecycle({
  application,
  setApplication,
}: UseApplicationLifecycleProps) {
  const { t } = useTranslation('expertRegistration')
  const format = useFormatters()

  const [supplement, setSupplement] = useState(false)
  const [supplementProgress, setSupplementProgress] = useState<number | null>(
    null
  )
  const [supplementFile, setSupplementFile] = useState<File | null>(null)
  const [explanation, setExplanation] = useState('')

  const [error, setError] = useState<RegistrationMessage | null>(null)
  const [notice, setNotice] = useState<RegistrationMessage | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const submitted = !!application && application.status !== 'DRAFT'
  const stage: Stage = application ? stageOf(application.status) : 'screening'

  const history = (application?.history ?? [])
    .filter((h) => h.fromStatus != null && h.toStatus !== 'AI_SCREENING')
    .map((h) => {
      const when = format.timestamp(h.at, 'Asia/Ho_Chi_Minh')
      const label = t(labels[STATUS_LABEL[h.toStatus]])
      return h.note ? `${when} · ${label}: ${h.note}` : `${when} · ${label}`
    })

  // Gate 1 requirements to supplement or not met, with the reviewer's note (BR-E28); NOT_APPLICABLE needs no action
  const eligibilityIssues = (application?.eligibility ?? [])
    .filter(
      (c): c is typeof c & { result: 'FAIL' | 'NEED_MORE_INFORMATION' } =>
        c.result === 'FAIL' || c.result === 'NEED_MORE_INFORMATION'
    )
    .map((c) => {
      const key = eligibilityCriterionKey(c.code)
      return {
        code: c.code,
        label: key ? t(key) : c.code,
        result: c.result,
        note: c.note ?? '',
      }
    })
  const reapplyAt = application?.earliestReapplyAt
    ? format.timestamp(application.earliestReapplyAt, 'Asia/Ho_Chi_Minh')
    : null
  const supplementDueAt = application?.rounds?.supplementDueAt
    ? format.timestamp(application.rounds.supplementDueAt, 'Asia/Ho_Chi_Minh')
    : null
  const decidedAt = application?.decidedAt
    ? format.timestamp(application.decidedAt, 'Asia/Ho_Chi_Minh')
    : null

  async function submitSupplement(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (submitting) return
    if (!supplementFile && !explanation.trim()) {
      setError({ key: 'validation.supplement' })
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      if (supplementFile) {
        setSupplementProgress(0)
        await applicationApi.upload(
          SUPPLEMENT_CODE,
          supplementFile,
          setSupplementProgress
        )
        setSupplementProgress(null)
      }
      setApplication(await applicationApi.supplement(explanation.trim()))
      setSupplement(false)
      setSupplementFile(null)
      setExplanation('')
      setNotice({ key: 'messages.supplementSent' })
    } catch (err) {
      setError(messageFor(err))
    } finally {
      setSupplementProgress(null)
      setSubmitting(false)
    }
  }

  return {
    submitted,
    stage,
    history,
    eligibilityIssues,
    reapplyAt,
    supplementDueAt,
    decidedAt,
    decisionNote: application?.decisionNote ?? null,
    supplement,
    supplementFile,
    supplementProgress,
    setSupplementFile,
    explanation,
    setExplanation,
    error: error ? t(error.key, error.params) : '',
    setError,
    notice: notice ? t(notice.key, notice.params) : '',
    setNotice,
    submitting,
    submitSupplement,
    requestSupplement: () => setSupplement(true),
    cancelSupplement: () => setSupplement(false),
  }
}
