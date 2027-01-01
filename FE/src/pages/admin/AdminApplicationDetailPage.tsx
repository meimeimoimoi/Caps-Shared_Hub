import { IdentityPreview } from '@/features/privacy/components/IdentityPreview'
import { useReviewAccess } from '@/features/expert-vetting/hooks/useReviewAccess'
import { ReviewPreviewPanel } from '@/features/expert-vetting/components/ReviewPreviewPanel'
import { ReviewerAssessmentHeader } from '@/features/reviewer/ReviewerAssessmentHeader'
import { readQueueContext, queueBackLink } from '@/features/reviewer/queueContext'
import { useMotion } from '@/components/ui/motion'
import { useCallback, useState, type KeyboardEvent } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ApiError, isMissingEndpoint } from '@/lib/api-client'
import {
  APPLICATION_RAIL_STEP,
  APPLICATION_STATUS,
  RAIL_APPLICATION,
} from '@/lib/constants'
import { ToolHeader } from '@/components/ui/layout/tool-header'
import { CaseHeader } from '@/components/ui/layout/case-header'
import { Toast } from '@/components/ui/feedback/toast'
import {
  errorToast,
  type ToastContent,
} from '@/components/ui/feedback/toast-content'
import { ReviewPageLayout } from '@/features/expert-vetting/components/ReviewPageLayout'
import { getEvidenceFile } from '../../features/expert-vetting/api/adminApi'
import { AiScreeningTab } from '../../features/expert-vetting/components/AiScreeningTab'
import { NextReviewBar } from '@/features/reviewer/NextReviewBar'
import { ClaimBar } from '../../features/expert-vetting/components/ClaimBar'
import { LeaveReviewGuard } from '../../features/expert-vetting/components/LeaveReviewGuard'
import { DecisionDialog } from '../../features/expert-vetting/components/DecisionDialog'
import { EligibilityDecisionPanel } from '../../features/expert-vetting/components/EligibilityDecisionPanel'
import { EligibilityReview } from '../../features/expert-vetting/components/EligibilityReview'
import {
  DecisionCard,
  AiSummaryCard,
} from '../../features/expert-vetting/components/DecisionSummary'
import { DocumentsTab } from '../../features/expert-vetting/components/DocumentsTab'
import { HistoryTab } from '../../features/expert-vetting/components/HistoryTab'
import { ProfileTab } from '../../features/expert-vetting/components/ProfileTab'
import {
  ELIGIBILITY_OUTCOME,
} from '../../features/expert-vetting/constants'
import { formatDate } from '../../features/expert-vetting/utils/applications'
import { useAdminNav } from '@/app/layouts/admin/useAdminNav'
import { useApplicationReview } from '../../features/expert-vetting/hooks/useApplicationReview'
import { useReviewClaim } from '../../features/expert-vetting/hooks/useReviewClaim'
import { useTranslation } from 'react-i18next'
import { LoadError } from '@/components/ui/feedback/load-error'

const DECISION_ERRORS = [
  'INVALID_ELIGIBILITY_CRITERIA',
  'INVALID_ELIGIBILITY_RESULT',
  'ELIGIBILITY_NOTE_REQUIRED',
  'EXPERIENCE_BELOW_MINIMUM',
  'SELF_REVIEW_NOT_ALLOWED',
  'APPLICATION_NOT_IN_REVIEW',
  'REVIEW_NOT_CLAIMED',
  'SCREENING_POINTS_UNRESOLVED',
  'INFORMATION_REQUEST_LIMIT',
] as const
type DecisionError = (typeof DECISION_ERRORS)[number]
const isDecisionError = (code?: string): code is DecisionError =>
  (DECISION_ERRORS as readonly (string | undefined)[]).includes(code)

type TabKey = 'profile' | 'documents' | 'ai' | 'history'

export default function AdminApplicationDetailPage({ embedded = false }: { embedded?: boolean }) {
  const { t } = useTranslation(['admin', 'common', 'reviewer'])
  const { id = '' } = useParams()
  const [params] = useSearchParams()
  const nav = useAdminNav(!embedded)
  const access = useReviewAccess('GATE_1', id)
  const review = useApplicationReview(id, access.canRead)
  const { detail, status } = review
  const claim = useReviewClaim('GATE_1', id, detail?.claim)
  // Set after concluding or releasing, to offer the next review in the reviewer workspace
  const [handedOff, setHandedOff] = useState(false)
  const tabs = [
    { key: 'profile', label: t('admin:detail.tabs.profile') },
    { key: 'documents', label: t('admin:detail.tabs.documents') },
    ...(detail?.screening
      ? [{ key: 'ai', label: t('admin:detail.tabs.ai') } as const]
      : []),
    { key: 'history', label: t('admin:detail.tabs.history') },
  ] as const
  const [chosenTab, setTab] = useState<TabKey | undefined>(() => embedded && params.get('tab') === 'history' ? 'history' : undefined)
  // Reviewers start from the applicant's own record so the AI suggestion does not anchor the assessment
  const tab: TabKey = chosenTab ?? (detail?.screening && !embedded ? 'ai' : 'profile')
  const [docKey, setDocKey] = useState<string>()
  const [confirming, setConfirming] = useState(false)
  const [refusedNote, setRefusedNote] = useState('')
  const [toast, setToast] = useState<ToastContent | null>(null)
  const clearToast = useCallback(() => setToast(null), [])
  const referenceMotion = useMotion<HTMLDivElement>({ preset: 'reveal', replayKey: `${detail?.id}:${tab}`, disabled: !embedded })
  const [queueContext] = useState(readQueueContext)
  const listPath = embedded ? queueBackLink(queueContext, 'GATE_1', params.get('returnTo')) : '/reviewer/gate-1'

  const listLink = (
    <Link
      to={listPath}
      className="text-fg-muted hover:text-fg-strong inline-flex min-h-10 items-center gap-2 rounded focus-visible:outline-2 focus-visible:outline-offset-4"
    >
      <ArrowLeft size={16} aria-hidden="true" />{embedded ? t('reviewer:backToQueue') : t('admin:navigation.pendingExperts')}
    </Link>
  )

  if (access.preview && !access.canRead) {
    return (
      <ReviewPageLayout embedded={embedded} {...nav} section="pending" breadcrumb={listLink}>
        <ReviewPreviewPanel
          preview={access.preview}
          pending={claim.pending}
          onClaim={() => void claim.claim().then(() => setHandedOff(false)).catch(() => setToast(errorToast(t('admin:claim.errors.failed'))))}
        />
        {toast && <Toast message={toast} onDone={clearToast} />}
      </ReviewPageLayout>
    )
  }

  if (!detail || !status) {
    return (
      <ReviewPageLayout
        embedded={embedded}
        {...nav}
        section="pending"
        breadcrumb={listLink}
        pendingCount={nav.pendingCount}
      >
        <h1 className="text-h1" aria-live="polite">
          {(access.isLoading || review.isLoading)
            ? t('common:loading')
            : (access.error || review.error) && !isMissingEndpoint(access.error ?? review.error)
              ? t('common:states.loadFailed')
              : t('admin:detail.notFound')}
        </h1>
        {(access.error || review.error) && !isMissingEndpoint(access.error ?? review.error) && <LoadError className="paper mt-6 px-4 py-8" />}
        <Link
          to={listPath}
          className="text-accent-text mt-3 inline-block underline"
        >
          {t('admin:detail.backToList')}
        </Link>
      </ReviewPageLayout>
    )
  }

  // Arrow keys, Home and End move both the selected tab and keyboard focus.
  const onTabKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = tabs.findIndex((t) => t.key === tab)
    const next = {
      ArrowRight: i + 1,
      ArrowLeft: i - 1,
      Home: 0,
      End: tabs.length - 1,
    }[e.key]
    if (next === undefined) return
    e.preventDefault()
    const key = tabs[(next + tabs.length) % tabs.length].key
    setTab(key)
    document.getElementById(`tab-${key}`)?.focus()
  }

  const errorText = (e: unknown) =>
    e instanceof ApiError && isDecisionError(e.code)
      ? t(`admin:eligibility.errors.${e.code}`)
      : t('admin:eligibility.errors.failed')

  const claimError = (e: unknown) =>
    e instanceof ApiError && (e.code === 'REVIEW_CLAIMED' || e.code === 'REVIEW_NOT_CLAIMED')
      ? t(`admin:claim.errors.${e.code}`)
      : t('admin:claim.errors.failed')
  const takeClaim = () =>
    void claim
      .claim()
      // Taken back after a release: the offer to move on no longer applies
      .then(() => setHandedOff(false))
      .catch((e: unknown) => setToast(errorToast(claimError(e))))
  const releaseClaim = () =>
    void claim
      .release()
      .then(() => {
        setHandedOff(true)
        setToast(t('admin:claim.released'))
      })
      .catch((e: unknown) => setToast(errorToast(claimError(e))))

  const finish = (note: string) => {
    const outcome = review.outcome
    return review
      .decide(note)
      .then(() => {
        setConfirming(false)
        setHandedOff(true)
        setTab('history')
        setToast(t(`admin:${ELIGIBILITY_OUTCOME[outcome].toast}`))
      })
      .catch((e: unknown) => {
        setConfirming(false)
        setRefusedNote(note)
        setToast(errorToast(errorText(e)))
      })
  }

  // Show a file in the document viewer of the reference panel, beside the assessment
  const showDocument = (key: string) => {
    setDocKey(key)
    setTab('documents')
    requestAnimationFrame(() => document.getElementById('panel-documents')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
  }

  // Open a blank tab first so the browser does not block the popup after the download
  const openFile = (evidenceId: string) => {
    const win = window.open('', '_blank')
    getEvidenceFile(detail.id, evidenceId)
      .then((blob) => {
        if (!blob || !win) throw new Error('no file')
        win.location.href = URL.createObjectURL(blob)
      })
      .catch(() => {
        win?.close()
        setToast(errorToast(t('admin:detail.documents.openFailed')))
      })
  }

  const blockers = [
    // Reviewers see why the form is locked before anything else
    detail.canDecide && !claim.heldByMe && {
      text: t('admin:detail.blockers.notClaimed'),
      tone: 'warning' as const,
    },
    review.remaining > 0 && {
      text: t('admin:eligibility.remaining', { count: review.remaining }),
    },
    review.unreviewedFlags > 0 && {
      text: t('admin:detail.blockers.flags', { count: review.unreviewedFlags }),
      tone: 'warning' as const,
    },
  ].filter((b) => !!b)

  const railStep = APPLICATION_RAIL_STEP[status]
  // The last step shows the status label once there is a result, e.g. "Được duyệt"
  const railSteps = [
    ...RAIL_APPLICATION.slice(0, -1),
    railStep >= RAIL_APPLICATION.length
      ? APPLICATION_STATUS[status].label
      : RAIL_APPLICATION[RAIL_APPLICATION.length - 1],
  ]
  const decided = !detail.canDecide
  // Only the reviewer holding the application can assess it; everyone else reads it
  const readOnly = !claim.heldByMe
  const history = [...review.history, ...claim.history].sort((a, b) => b.at.localeCompare(a.at))
  const jobTitle = [detail.jobTitle, detail.company].filter(Boolean).join(', ')
  const years = t('admin:detail.meta.years', { count: detail.years })

  return (
    <ReviewPageLayout
      embedded={embedded}
      {...nav}
      section="pending"
      title={detail.name}
      breadcrumb={
        <>
          {listLink} <span aria-hidden="true">/</span>{' '}
          <span className="text-fg-strong" aria-current="page">
            {detail.name}
          </span>
        </>
      }
    >
      {embedded ? null : decided ? (
        <CaseHeader
          code={detail.id}
          title={detail.name}
          meta={[
            [t('admin:detail.meta.jobTitle'), jobTitle],
            [t('admin:detail.meta.experience'), years],
            [t('admin:detail.meta.submitted'), formatDate(detail.submittedAt)],
          ]}
          rail={{ steps: railSteps, current: railStep }}
        />
      ) : (
        <ToolHeader
          code={detail.id}
          subtitle={[detail.name, detail.jobTitle, years]
            .filter(Boolean)
            .join(' · ')}
          rail={{ steps: railSteps, current: railStep }}
        />
      )}

      {embedded && (
        <ReviewerAssessmentHeader name={detail.name} gate="GATE_1" statusCode={status} status={APPLICATION_STATUS[status]} submittedAt={detail.submittedAt} years={detail.years} role={jobTitle} />
      )}

      {embedded && handedOff && (
        <div className="mt-5">
          <NextReviewBar currentId={detail.id} gate="GATE_1" />
        </div>
      )}
      <div className={embedded ? 'mt-2' : 'mt-5'}>
        <ClaimBar
          className={embedded ? "bg-paper border-border-subtle rounded-2xl border px-5 py-4" : undefined}
          current={claim.current}
          canClaim={claim.canClaim}
          claimable={detail.canDecide}
          pending={claim.pending}
          onClaim={takeClaim}
          onRelease={releaseClaim}
        />
      </div>

      {import.meta.env.DEV && import.meta.env.VITE_FIX06_IDENTITY === 'true' && claim.heldByMe && detail.canDecide &&
        <IdentityPreview key={detail.id} application={detail.id} review />}

      {/* While assessing, the reference panel widens when a document is open so files are readable beside the
          editor. Once decided, the columns stay fixed: the record is read on the left and the short result card
          does not jump in width when switching tabs. */}
      {/* Both columns share the row height: the assessment sets it and the reference panel scrolls inside it */}
      <div className={cn('mt-5 grid items-start gap-5', !embedded && 'xl:items-stretch', embedded ? 'xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]' : decided ? 'xl:grid-cols-[minmax(0,1.25fr)_minmax(320px,0.75fr)]' : tab === 'documents' ? 'xl:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]' : 'xl:grid-cols-[minmax(300px,0.8fr)_minmax(0,1.2fr)]')}>
        {/* Reviewer panels follow page scrolling; the Admin panel retains its internal scrolling. */}
        {/* While assessing, the panel takes the editor's height and scrolls inside it. Once decided it shows
            everything at its own height and the result card beside it stretches to match, so nothing scrolls */}
        <div className={cn('border-border bg-surface order-2 min-w-0 overflow-hidden rounded-2xl border xl:flex xl:flex-col', embedded ? 'xl:order-2' : 'xl:order-1', !embedded && !decided && 'xl:h-0 xl:min-h-full')}>
          <div
            role="tablist"
            aria-label={t('admin:detail.tabAria')}
            onKeyDown={onTabKey}
            className={cn('border-border flex shrink-0 border-b', embedded ? 'gap-0 px-0' : 'gap-4 overflow-x-auto px-4')}
          >
            {tabs.map(({ key, label }) => (
              <button
                key={key}
                type="button"
                role="tab"
                id={`tab-${key}`}
                aria-controls={tab === key ? `panel-${key}` : undefined}
                aria-selected={tab === key}
                tabIndex={tab === key ? 0 : -1}
                onClick={() => setTab(key)}
                className={cn(
                  '-mb-px min-h-11 shrink-0 border-b-2 px-0.5 text-sm whitespace-nowrap transition-colors focus-visible:!outline-none focus-visible:text-text-strong focus-visible:underline focus-visible:underline-offset-4',
                  embedded && 'flex min-w-0 flex-1 basis-0 items-center justify-center px-1 duration-150 hover:bg-surface-muted hover:text-accent-text focus-visible:bg-surface-muted focus-visible:!no-underline',
                  tab === key
                    ? 'border-text-strong text-fg-strong font-medium'
                    : 'text-fg-muted border-transparent'
                )}
              >
                {label}
                {key === 'documents' && <span className="text-text-muted ml-1.5 text-xs tabular-nums">{detail.documents.length}</span>}
                {key === 'ai' && (detail.screening?.openPointCount ?? 0) > 0 && (
                  <span className="bg-warning/15 text-warning ml-1.5 rounded-full px-1.5 py-0.5 text-xs tabular-nums">
                    {detail.screening!.openPointCount}
                  </span>
                )}
              </button>
            ))}
          </div>

          <div
            ref={referenceMotion}
            role="tabpanel"
            id={`panel-${tab}`}
            aria-labelledby={`tab-${tab}`}
            tabIndex={0}
            className={cn('p-4 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent/50', !embedded && !decided && 'xl:min-h-0 xl:flex-1 xl:overflow-y-auto')}
          >
            {tab === 'ai' && detail.screening && (
              <AiScreeningTab
                compact={embedded}
                screening={detail.screening}
                documents={detail.documents}
                canResolve={!readOnly && detail.canDecide}
                busy={review.screeningBusy}
                onResolveChecked={(pointId, reason) =>
                  review.resolvePoint(pointId, 'CHECKED', reason).then(
                    () => true,
                    (e: unknown) => {
                      setToast(errorToast(claimError(e)))
                      return false
                    }
                  )
                }
                onUseForSupplement={(point) =>
                  review
                    .usePointForSupplement(point)
                    .catch((e: unknown) => setToast(errorToast(claimError(e))))
                }
                onReopenPoint={(pointId) =>
                  review
                    .resolvePoint(pointId, 'REOPEN')
                    .catch((e: unknown) => setToast(errorToast(claimError(e))))
                }
                onRetry={() =>
                  review
                    .retryScreening()
                    .catch((e: unknown) => setToast(errorToast(claimError(e))))
                }
                onAssignSupplementGroup={(evidenceId, groupCode) =>
                  review
                    .assignSupplementGroup(evidenceId, groupCode)
                    .catch((e: unknown) => setToast(errorToast(claimError(e))))
                }
                onOpenDocument={showDocument}
              />
            )}
            {tab === 'profile' && (
              <ProfileTab
                detail={detail}
                directOpen={embedded}
                onOpenDocument={(key) => {
                  setDocKey(key)
                  setTab('documents')
                }}
              />
            )}
            {tab === 'documents' && (
              <DocumentsTab
                compact={embedded}
                key={docKey}
                documents={detail.documents}
                submissions={detail.submissions ?? []}
                initialCode={docKey}
                onOpenFile={openFile}
                loadFile={(evidenceId) => getEvidenceFile(detail.id, evidenceId)}
              />
            )}
            {tab === 'history' && <HistoryTab reviewer={embedded} variant="panel" history={history} />}
          </div>
        </div>

        {/* The primary workspace is wider than the reference panel. */}
        {decided ? (
          <div className={cn('order-1 space-y-4 md:space-y-6 xl:flex xl:flex-col', embedded ? 'xl:order-1' : 'xl:order-2')}>
            {/* Stretches to the reference panel's height so both cards end on the same line */}
            <DecisionCard reviewer={embedded} detail={detail} className="xl:flex-1" />
            {detail.screening && (
              <AiSummaryCard
                screening={detail.screening}
                onOpenDetail={() => setTab('ai')}
              />
            )}
          </div>
        ) : (
          <div className={cn('order-1 min-w-0 xl:flex xl:min-h-[36rem] xl:flex-col', embedded ? 'xl:order-1' : 'xl:order-2')}>
            <EligibilityReview
              directOpen={embedded}
              key={detail.id}
              detail={detail}
              assessments={review.assessments}
              disabled={review.deciding || readOnly}
              onResult={review.setResult}
              onNote={review.setNote}
              setAsideNote={review.setAsideNote}
              onRestoreNote={review.restoreNote}
              onShowDocument={showDocument}
              onOpenAiTab={() => setTab('ai')}
            />
        <EligibilityDecisionPanel
          compact={embedded}
          outcome={review.outcome}
          blockers={blockers}
          disabled={!review.canDecide || readOnly}
          onConfirm={() => setConfirming(true)}
        />
          </div>
        )}
      </div>



      {confirming && (
        <DecisionDialog
          reviewer={embedded}
          applicantName={detail.name}
          outcome={review.outcome}
          assessments={review.assessments}
          submitting={review.deciding}
          initialNote={refusedNote}
          onCancel={() => setConfirming(false)}
          onConfirm={(note) => void finish(note)}
        />
      )}
      <LeaveReviewGuard dirty={review.dirty && claim.heldByMe} />
      {toast && <Toast message={toast} onDone={clearToast} />}
    </ReviewPageLayout>
  )
}
