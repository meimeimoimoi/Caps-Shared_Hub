import { Trans, useTranslation } from 'react-i18next'
import { PageHeader } from '@/components/ui/layout/page-header'
import { Link } from 'react-router-dom'
import { ArrowRight, Clock3, RefreshCw } from 'lucide-react'
import { labels, registrationPhase } from '../constants'
import { RegistrationJourney } from './RegistrationJourney'
import type { Stage } from '../types'
import { SupplementForm, type SupplementFormProps } from './SupplementForm'
import type { Qualification, QualificationStatus } from '@/features/expert-qualifications/types'
import { COMPETENCY_CODES } from '@/features/expert-qualifications/constants'
import { ApprovedSetup, type ApprovedSetupState } from './ApprovedSetup'
import { Gate1Status, Gate1Results, gate1State, type Gate1StatusProps } from './Gate1Status'

/** Gate 1 requirement to supplement or not met, with the reviewer's note */
export interface EligibilityIssue {
  code: string
  label: string
  result: 'FAIL' | 'NEED_MORE_INFORMATION'
  note: string
}

export interface ApplicationStatusProps {
  onRefresh: () => void
  refreshing: boolean
  stage: Stage
  applicationStatus?: string | null
  gate1?: Gate1StatusProps
  /** Service whose qualification is furthest along, once the expert is eligible */
  serviceName?: string
  approvedSetup?: ApprovedSetupState

  qualificationState?: {
    id: string
    status: QualificationStatus
    canRegister: boolean
    reapplyDate?: string | null
    data?: Qualification
    loading: boolean
    failed: boolean
  }
  eligibilityIssues?: EligibilityIssue[]
  /** Formatted earliest date for a new application after NOT_ELIGIBLE */
  reapplyAt?: string | null
  /** Formatted time of the closing decision */
  decidedAt?: string | null
  decisionNote?: string | null
  /** Rounds of more information asked for so far and the policy limit */
  rounds?: { used: number; max: number }
  /** Formatted time after which the reviewer may decide without the supplement */
  supplementDueAt?: string | null
  supplement: boolean
  terminal: boolean
  history: string[]
  supplementFormProps: SupplementFormProps
  /** Stage preview control: only in dev demo mode */
  onRequestSupplement: () => void
}

const btnPrimary = 'btn btn-primary no-underline'
const noteCls =
  'px-[18px] py-4 bg-ex-note-bg rounded-[5px] my-5 text-sm [&>p:last-child]:mb-0'
const mutedCls = 'text-[13px] text-ex-muted font-normal'
type Phase =
  | 'terminal'
  | 'supplement'
  | 'additional'
  | 'approved'
  | 'eligible'
  | 'screening'
  | 'eligibility'
  | 'review'

const PHASE_VIEW = {
  terminal: { tone: 'danger', pill: 'status.outcome', title: 'status.reassess' },
  supplement: { tone: 'warning', pill: 'status.action', title: 'status.supplement' },
  additional: { tone: 'warning', pill: 'status.action', title: 'status.next' },
  approved: { tone: 'success', pill: 'status.complete', title: 'status.selectedApproved' },
  eligible: { tone: 'success', pill: 'status.complete', title: 'status.next' },
  screening: { tone: 'progress', pill: 'status.inProgress', title: 'status.screening' },
  eligibility: { tone: 'progress', pill: 'status.inProgress', title: 'status.eligibilityTitle' },
  review: { tone: 'progress', pill: 'status.inProgress', title: 'status.next' },
} as const satisfies Record<
  Phase,
  { tone: 'danger' | 'warning' | 'success' | 'progress'; pill: string; title: string }
>

function IssueList({
  title,
  issues,
  decisionNote,
}: {
  title: string
  issues: EligibilityIssue[]
  decisionNote?: string | null
}) {
  return (
    <>
      <strong>{title}</strong>
      <ul className="mt-2 mb-3 list-disc space-y-1 pl-5">
        {issues.map((i) => (
          <li key={i.code}>
            <span className="font-semibold">{i.label}</span>
            {i.note && <span className="whitespace-pre-line">: {i.note}</span>}
          </li>
        ))}
      </ul>
      {decisionNote && <p className="whitespace-pre-line">{decisionNote}</p>}
    </>
  )
}



export function ApplicationStatus({
  onRefresh,
  refreshing,
  stage,
  applicationStatus,
  eligibilityIssues = [],
  reapplyAt = null,
  decidedAt = null,
  decisionNote = null,
  rounds,
  supplementDueAt = null,
  supplement,
  terminal,
  history,
  supplementFormProps,
  onRequestSupplement,
  serviceName = '',
  qualificationState,
  approvedSetup,
  gate1,
}: ApplicationStatusProps) {
  const { t } = useTranslation('expertRegistration')
  const { t: expertT } = useTranslation('expert')
  const qualificationStatus = qualificationState?.data?.status ?? qualificationState?.status
  const qualificationOutcome = qualificationStatus === 'PREPARING' || qualificationStatus === 'FAIL' || qualificationStatus === 'SUSPENDED'
    ? qualificationStatus
    : undefined
  const outcomeData = qualificationOutcome ? qualificationState?.data : undefined
  // Suspension reasons are access events; DecisionNote may still contain the old review result.
  const outcomeNote = qualificationOutcome === 'SUSPENDED'
    ? outcomeData?.history.findLast((event) => event.toStatus === 'SUSPENDED')?.note
    : outcomeData?.decisionNote
  // Detail is authoritative when the overview has not caught up with a review change.
  const needsCompetencyEvidence = qualificationStatus === 'NEED_MORE_INFORMATION'
  const competencySupplement = needsCompetencyEvidence ? qualificationState : undefined
  const qualificationData = competencySupplement?.data
  const newEvidenceRequired = qualificationData?.awaitsNewEvidence ?? false
  const competencyIssues = qualificationData?.competencies.filter((item) =>
    newEvidenceRequired
      ? qualificationData.newEvidenceRequiredFor.includes(item.code)
      : item.result === 'NEED_MORE_INFORMATION'
  ) ?? []

  const visibleHistory = history.filter((entry) => !/demo/i.test(entry))
  const toSupplement = eligibilityIssues.filter(
    (i) => i.result === 'NEED_MORE_INFORMATION'
  )
  const ineligible = stage === 'ineligible'
  // POL-EXP-REAPP: a new application needs a change for every failed criterion, not only the wait
  const toChange = eligibilityIssues.filter((i) => i.result === 'FAIL')
  // One phase drives pill tone, pill text and heading, so they cannot disagree
  const phase: Phase = terminal
    ? 'terminal'
    : supplement
      ? 'supplement'
      : stage === 'additional'
        ? 'additional'
        : stage === 'approved'
          ? 'approved'
          : stage === 'eligible'
            ? 'eligible'
            : stage === 'screening'
              ? 'screening'
              : stage === 'eligibility'
                ? 'eligibility'
                : 'review'
  const view = PHASE_VIEW[phase]
  const showGate1 = !!gate1 && !qualificationStatus && ['eligibility', 'screening', 'additional', 'ineligible', 'eligible'].includes(stage)
  const gate1Phase = gate1 ? gate1State(gate1.application.status) : 'waiting'
  const tone = qualificationOutcome === 'FAIL' || qualificationOutcome === 'SUSPENDED'
    ? 'danger'
    : competencySupplement || qualificationOutcome === 'PREPARING' ? 'warning' : view.tone

  return (
    <>
      <PageHeader
        className="expert-status-header"
        title={t('journey.title')}
        help={
          qualificationOutcome ? t(`gate2Status.${qualificationOutcome}.next`) : stage === 'eligible' ? t('status.eligibleNext') : t('status.track')
        }
        badge={<span className={`inline-flex rounded-md px-2.5 py-1.5 text-xs font-semibold ${tone === 'danger' ? 'bg-danger-soft text-danger' : tone === 'success' ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'}`}>{showGate1 ? t(`gate1.${gate1Phase}.badge`) : qualificationOutcome ? t(`gate2Status.${qualificationOutcome}.badge`) : competencySupplement ? t('gate2Supplement.badge') : t(labels[stage])}</span>}
        actions={<button type="button" onClick={onRefresh} disabled={refreshing || supplementFormProps.submitting} aria-busy={refreshing} className="btn btn-primary min-w-36"><RefreshCw size={16} aria-hidden="true" className={refreshing ? 'animate-spin motion-reduce:animate-none' : ''} />{t(refreshing ? 'portal.refreshing' : 'portal.refresh')}</button>}
      />

      <div className="col-span-full">
        <RegistrationJourney
          phase={registrationPhase(applicationStatus, qualificationStatus ?? (stage === 'approved' ? 'APPROVED_FOR_SERVICE' : stage === 'competency' || stage === 'final' ? 'COMPETENCY_REVIEW' : null))}
          qualificationId={qualificationState?.id}
          attention={qualificationOutcome === 'SUSPENDED' ? 'suspended' : qualificationOutcome === 'FAIL' || stage === 'ineligible' ? 'failed' : competencySupplement || stage === 'additional' ? 'supplement' : undefined}
        />
      </div>

      <section
        className={`expert-status-action ${terminal ? 'is-terminal' : ''} ${showGate1 && gate1Phase === 'waiting' ? 'is-awaiting-review' : ''}`}
      >
        <h2>{showGate1 ? t(`gate1.${gate1Phase}.title`) : qualificationOutcome ? t(`gate2Status.${qualificationOutcome}.title`) : competencySupplement ? t(newEvidenceRequired ? 'gate2Supplement.newEvidenceTitle' : 'gate2Supplement.title') : t(view.title)}</h2>
        {showGate1 && gate1 ? <Gate1Status {...gate1} /> : qualificationOutcome && qualificationState ? (
          <>
            <p>{t(`gate2Status.${qualificationOutcome}.next`)}</p>
            {qualificationState.loading ? <p role="status">{t('gate2Status.loading')}</p>
              : qualificationState.failed ? <p role="alert">{t('gate2Status.loadFailed')}</p>
              : outcomeData && (
                <div className="my-5 space-y-4">
                  {qualificationOutcome === 'PREPARING' ? (
                    <ol className="!m-0 list-decimal space-y-2 !pl-5 marker:font-semibold marker:text-accent-text">
                      <li>{t('gate2Status.PREPARING.evidence')}</li>
                      <li>{t('gate2Status.PREPARING.submit')}</li>
                    </ol>
                  ) : (
                    <>
                      <div className="rounded-lg bg-sunken p-4">
                        <h3 className="!mb-2 text-sm font-semibold">{t('gate2Status.reason')}</h3>
                        <p className="!mb-0 whitespace-pre-wrap break-words">{outcomeNote?.trim() || t('gate2Status.noReason')}</p>
                      </div>
                      {qualificationOutcome === 'FAIL' && <ul className="!m-0 list-none divide-y divide-border-subtle !p-0">
                        {outcomeData.competencies.filter((item) => item.result === 'FAIL').map((item) => (
                          <li key={item.code} className="py-3">
                            <strong className="text-accent-text">{COMPETENCY_CODES.includes(item.code as typeof COMPETENCY_CODES[number]) ? expertT(`qualifications.competencies.${item.code as typeof COMPETENCY_CODES[number]}`) : item.code}</strong>
                            {item.note?.trim() && <p className="!mt-2 !mb-0 whitespace-pre-wrap break-words">{item.note}</p>}
                          </li>
                        ))}
                      </ul>}
                    </>
                  )}
                </div>
              )}
            {qualificationOutcome === 'FAIL' && (
              <div className="my-4 rounded-lg bg-accent-soft p-4">
                {qualificationState.reapplyDate && <p className="!mb-2 font-semibold tabular-nums">{t('gate2Status.FAIL.reapplyFrom', { date: qualificationState.reapplyDate })}</p>}
                <p className="!mb-0">{t(qualificationState.canRegister ? 'gate2Status.FAIL.canReapply' : 'gate2Status.FAIL.wait')}</p>
              </div>
            )}
            <div className="mt-5 flex flex-wrap justify-end gap-3">
              <Link to={`/expert/qualifications/${encodeURIComponent(qualificationState.id)}`} className={qualificationOutcome === 'PREPARING' ? btnPrimary : 'btn btn-secondary no-underline'}>
                {t(qualificationOutcome === 'PREPARING' ? 'gate2Status.PREPARING.action' : 'gate2Status.details')}<ArrowRight size={16} aria-hidden="true" />
              </Link>
              {qualificationOutcome === 'FAIL' && qualificationState.canRegister && (
                <Link to="/expert/qualifications" className={btnPrimary}>{t('gate2Status.FAIL.action')}<ArrowRight size={16} aria-hidden="true" /></Link>
              )}
            </div>
          </>
        ) : competencySupplement ? (
          <>
            {competencySupplement.loading ? (
              <p role="status">{t('gate2Supplement.loading')}</p>
            ) : competencySupplement.failed ? (
              <p role="alert">{t('gate2Supplement.loadFailed')}</p>
            ) : qualificationData ? (
              <div className="my-5 space-y-4">
                {qualificationData.decisionNote?.trim() && (
                  <div className="rounded-lg bg-accent-soft p-4">
                    <h3 className="!mb-2 text-sm font-semibold">{t('gate2Supplement.reviewerNote')}</h3>
                    <p className="!mb-0 whitespace-pre-wrap break-words">{qualificationData.decisionNote}</p>
                  </div>
                )}
                {competencyIssues.length > 0 && (
                  <ul className="!m-0 list-none divide-y divide-border-subtle !p-0">
                    {competencyIssues.map((item) => (
                      <li key={item.code} className="py-3 first:pt-0">
                        <strong className="text-accent-text">{COMPETENCY_CODES.includes(item.code as typeof COMPETENCY_CODES[number]) ? expertT(`qualifications.competencies.${item.code as typeof COMPETENCY_CODES[number]}`) : item.code}</strong>
                        {item.note?.trim() && <p className="!mt-2 !mb-0 whitespace-pre-wrap break-words">{item.note}</p>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : null}
            <div className="mt-5 flex justify-end">
              <Link to={`/expert/qualifications/${encodeURIComponent(competencySupplement.id)}`} className={btnPrimary}>
                {t('gate2Supplement.action')}<ArrowRight size={16} aria-hidden="true" />
              </Link>
            </div>
          </>
        ) : supplement ? (
          <SupplementForm {...supplementFormProps} />
        ) : stage === 'additional' ? (
          <>
            <p>{t('status.additional')}</p>
            {!!rounds?.used && (
              <p className={mutedCls}>
                {t('status.rounds', { used: rounds.used, max: rounds.max })}
              </p>
            )}
            <div className={noteCls}>
              {toSupplement.length ? (
                <IssueList
                  title={t('status.toSupplement')}
                  issues={toSupplement}
                  decisionNote={decisionNote}
                />
              ) : (
                <>
                  <strong>{t('status.qualification')}</strong>
                  <p>{t('status.clarify')}</p>
                </>
              )}
              <small>
                {supplementDueAt
                  ? t('dynamic.supplementDue', { date: supplementDueAt })
                  : t('status.noDeadline')}
              </small>
            </div>
            <button className={btnPrimary} onClick={onRequestSupplement}>
              {t('status.provide')}
              <ArrowRight size={16} />
            </button>
          </>
        ) : terminal ? (
          <>
            <p>
              {ineligible
                ? t('status.eligibilityUnmet')
                : t('status.competencyUnmet')}
            </p>
            <div className={noteCls}>
              {ineligible && eligibilityIssues.length ? (
                <IssueList
                  title={t('status.unmetCriteria')}
                  issues={eligibilityIssues}
                  decisionNote={decisionNote}
                />
              ) : (
                <>
                  <strong>{t('status.illustrative')}</strong>
                  <p>
                    {ineligible
                      ? t('status.experienceUnmet')
                      : t('status.evidenceUnmet')}
                  </p>
                </>
              )}
            </div>
            {ineligible && decidedAt && (
              <p>{t('dynamic.decidedAt', { date: decidedAt })}</p>
            )}
            <p>
              {ineligible && reapplyAt
                ? t('dynamic.reapplyFrom', { date: reapplyAt })
                : t('status.reapplyAfterWait')}
            </p>
            {ineligible && toChange.length > 0 && (
              <p>
                {t('dynamic.changeBeforeReapply', {
                  criteria: toChange.map((i) => i.label).join(', '),
                })}
              </p>
            )}
            <p>{t('status.corrections')}</p>
          </>
        ) : stage === 'approved' ? (
          <>
            <p>
              <Trans
                ns="expertRegistration"
                i18nKey="dynamic.approved"
                values={{ service: serviceName }}
                components={{ service: <strong /> }}
              />
            </p>
            <ApprovedSetup setup={approvedSetup} />
          </>
        ) : stage === 'eligible' ? (
          <>
            <p>{t('status.eligible')}</p>
            <p>{t('status.catalogue')}</p>
            {/* Next step: competency evidence. With one service it was opened automatically; otherwise the expert
                registers a service there first */}
            <Link to="/expert/qualifications" className={btnPrimary}>
              {t('status.preview')}
              <ArrowRight size={16} />
            </Link>
          </>
        ) : stage === 'returned' ? (
          <p>{t('status.returned')}</p>
        ) : (
          <>
            <p>
              {stage === 'screening'
                ? t('status.aiDescription')
                : stage === 'eligibility'
                  ? t('status.eligibilityDescription')
                  : stage === 'competency'
                    ? t('status.competencyDescription', { service: serviceName })
                    : t('status.finalDescription')}
            </p>
            {(stage === 'competency' || stage === 'final') && (
              <Link to="/expert/qualifications" className={btnPrimary}>
                {t('status.viewQualifications')}
                <ArrowRight size={16} />
              </Link>
            )}
          </>
        )}
        {!terminal &&
          !showGate1 &&
          !qualificationOutcome &&
          !competencySupplement &&
          !supplement &&
          stage !== 'additional' &&
          stage !== 'approved' &&
          stage !== 'eligible' && (
            <div className="expert-status-reassurance">
              <Clock3 size={17} aria-hidden="true" />
              <span>{t('status.noAction')}</span>
            </div>
          )}
        {!showGate1 && gate1?.application.status === 'ELIGIBLE' && <Gate1Results application={gate1.application} />}
        {visibleHistory.length > 0 && (
          <details className="motion-details expert-status-activity">
            <summary className="min-h-11 cursor-pointer text-sm font-semibold">{t('status.history')}</summary>
            <ol>
              {[...visibleHistory].reverse().map((h, i) => (
                <li key={i}>{h}</li>
              ))}
            </ol>
          </details>
        )}
      </section>
    </>
  )
}
