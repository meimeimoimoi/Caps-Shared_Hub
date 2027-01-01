import { Toast } from '@/components/ui/feedback/toast'
import { errorToast } from '@/components/ui/feedback/toast-content'
import { RegistrationErrorContext } from '@/features/expert-registration/hooks/useEvidencePreview'
import { IdentityPreview } from '@/features/privacy/components/IdentityPreview'
import { useTranslation } from 'react-i18next'
import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { Modal } from '@/components/ui/feedback/modal'
import { useFormatters } from '@/hooks/useFormatters'
import { useLocation, useNavigate } from 'react-router-dom'
import { FileText, Briefcase, UserRound, ChevronDown } from 'lucide-react'
import { useRegistrationMotion } from '../../features/expert-registration/hooks/useRegistrationMotion'
import { useWizardMotion } from '../../features/expert-registration/hooks/useWizardMotion'
import { useScrollReveal } from '@/hooks/useScrollReveal'
import { mergeRefs } from '@/lib/merge-refs'

import {
  DOCUMENTS_STEP,
  PROFILE_STEP,
  REVIEW_STEP,
  steps,
  registrationPhase,
} from '../../features/expert-registration/constants'
import { ApplicationStatus } from '../../features/expert-registration/components/ApplicationStatus'
import { WizardFooter } from '../../features/expert-registration/components/WizardFooter'
import { ExpertProfileStep } from '../../features/expert-registration/components/steps/ExpertProfileStep'
import { SupportingDocuments } from '../../features/expert-registration/components/steps/SupportingDocuments'
import { IdentityDocuments } from '../../features/expert-registration/components/IdentityDocuments'
import { RegistrationSummary } from '../../features/expert-registration/components/steps/RegistrationSummary'
import { ReviewSubmit } from '../../features/expert-registration/components/steps/ReviewSubmit'
import { useRegistrationForm } from '../../features/expert-registration/hooks/useRegistrationForm'
import { useApplicationLifecycle } from '../../features/expert-registration/hooks/useApplicationLifecycle'
import { useExpertApplication } from '../../features/expert-registration/hooks/useExpertApplication'
import { useQualificationOverview } from '@/features/expert-qualifications/hooks/useQualifications'
import {
  getQualification,
  qualificationKeys,
} from '@/features/expert-qualifications/api/qualificationsApi'
import { useExpertContext } from '@/features/expert-context'
import { criterionOf } from '../../features/expert-registration/api/applicationApi'
import type { Stage } from '../../features/expert-registration/types'
import { ApplicationProgressRail } from '../../features/expert-registration/components/ApplicationProgressRail'
import { RegistrationJourney } from '../../features/expert-registration/components/RegistrationJourney'
import { Gate1Requests } from '@/features/expert-registration/components/Gate1Status'
import { CaseDisclosure } from '@/features/review-case/components/CaseDisclosure'
import { expertPageCls } from './expertPageClass'

/* ── Shared sub-components ── */

/* ── Reusable style constants ── */

/** The signed-in user's expert application inside the Expert Portal: the draft wizard, then its review status. */
export default function ExpertApplicationPage() {
  const { t } = useTranslation('expertRegistration')
  const format = useFormatters()
  const { i18n } = useTranslation()
  const i18nLocale = i18n.language?.startsWith('en') ? 'en-GB' : 'vi-VN'
  useEffect(() => {
    document.title = `${t('journey.title')} | Shared Hub`
  }, [t])

  const motionRef = useRegistrationMotion()
  const scrollRevealRef = useScrollReveal()
  const {
    application,
    setApplication,
    loading,
    loadFailed,
    refreshFailed,
    reload,
    refreshing,
  } = useExpertApplication()
  const location = useLocation()
  const navigate = useNavigate()
  useEffect(() => {
    if (location.state)
      navigate(location.pathname + location.search, {
        replace: true,
        state: null,
      })
  }, [location.pathname, location.search, location.state, navigate])
  const {
    submitted,
    stage: applicationStage,
    history,
    eligibilityIssues,
    reapplyAt,
    supplementDueAt,
    decidedAt,
    decisionNote,
    supplement,
    explanation,
    error: lifecycleError,
    setError: setLifecycleError,
    notice: lifecycleNotice,
    submitting: lifecycleSubmitting,
    setNotice: setLifecycleNotice,
    submitSupplement,
    requestSupplement,
    setSupplementFile,
    setExplanation,
    cancelSupplement,
    supplementFile,
    supplementProgress,
  } = useApplicationLifecycle({
    application,
    setApplication,
  })

  const {
    profile,
    step,
    submitting,
    confirmingSubmission,
    cancelSubmission,
    confirmSubmission,
    isUploading,
    files,
    fields,
    activeCriterion,
    setActiveCriterion,
    declarations,
    agreed,
    toggleAgreed,
    supplementing,
    supplementNote,
    setSupplementNote,
    autoSave,
    flushAutoSave,
    retryAutoSave,
    error,
    setError,
    notice,
    avatar,
    avatarPreview,
    independent,
    draftSaved,
    formErrors,
    heading,
    formRef,
    setNotice,
    update,
    move,
    furthest,
    returnToReview,
    chooseFiles,
    advance,
    clearFormError,
    updateAvatar,
    removeFile,
    saveDraft,
    startReapplication,
  } = useRegistrationForm({ application, setApplication })
  // While more information is requested the wizard opens again: details, files and an explanation,
  // then the last step resubmits (same Application)
  const showWizard = !submitted || (supplement && supplementing)
  useEffect(() => {
    if (supplement && application && !supplementing) cancelSupplement()
  }, [supplement, application, supplementing, cancelSupplement])
  // Evidence groups the reviewer asked to supplement, with their note; the other groups are locked
  const requested: Record<string, string> | undefined = supplementing
    ? Object.fromEntries(
        eligibilityIssues
          .filter((i) => i.result === 'NEED_MORE_INFORMATION')
          .flatMap((i) => {
            const c = criterionOf(i.code)
            return c ? [[c, i.note]] : []
          })
      )
    : undefined
  const openGate1Supplement = () => {
    requestSupplement()
    const profileRequested = eligibilityIssues.some(
      (issue) =>
        issue.result === 'NEED_MORE_INFORMATION' && issue.code === 'EV-06'
    )
    move(profileRequested ? PROFILE_STEP : DOCUMENTS_STEP)
    const first = Object.keys(requested ?? {})[0]
    if (first) setActiveCriterion(first)
  }
  const wizardBodyRef = useWizardMotion(step, showWizard)
  const visibleNotice = [notice, lifecycleNotice].find(Boolean) ?? ''
  // Eligibility only opens the service step: the furthest service qualification decides where the expert is
  const overview = useQualificationOverview()
  useEffect(() => {
    if (applicationStage === 'eligible') void overview.refetch()
  }, [applicationStage, overview.refetch])
  const nextQualificationId = overview.data?.services.find(
    (service) => service.qualificationId
  )?.qualificationId
  const serviceStep = (
    [
      ['APPROVED_FOR_SERVICE', 'approved'],
      ['PENDING_FINAL_APPROVAL', 'final'],
      ['COMPETENCY_REVIEW', 'competency'],
      ['NEED_MORE_INFORMATION', 'competency'],
      ['PREPARING', 'competency'],
      ['FAIL', 'competency'],
      ['SUSPENDED', 'competency'],
    ] as const
  )
    .map(([status, step]) => ({
      step: step as Stage,
      service: overview.data?.services.find((s) => s.status === status),
    }))
    .find((x) => x.service)
  const stage: Stage =
    applicationStage === 'eligible' && serviceStep
      ? serviceStep.step
      : applicationStage
  const approvedContext = useExpertContext({ enabled: stage === 'approved' })
  const statusQualificationId =
    applicationStage === 'eligible' &&
    ['NEED_MORE_INFORMATION', 'PREPARING', 'FAIL', 'SUSPENDED'].includes(
      serviceStep?.service?.status ?? ''
    )
      ? (serviceStep?.service?.qualificationId ?? null)
      : null
  const qualification = useQuery({
    queryKey: qualificationKeys.detail(statusQualificationId ?? ''),
    queryFn: ({ signal }) => getQualification(statusQualificationId!, signal),
    enabled: !!statusQualificationId,
  })
  const terminal = stage === 'ineligible' || stage === 'failed'
  // Files held by the whole application against the server's current limit
  const uploadQuota = application
    ? {
        used: application.evidence.length,
        max: application.maxFiles,
      }
    : undefined

  // Auto-save status of the draft (only after the user changed something), shown beside the save button
  const autoSaveStatus =
    autoSave.status === 'idle' ? null : (
      <>
        {autoSave.status === 'pending' ? (
          t('wizard.unsaved')
        ) : autoSave.status === 'saving' ? (
          t('autoSave.saving')
        ) : autoSave.status === 'saved' ? (
          t('autoSave.saved', {
            time: autoSave.at?.toLocaleTimeString(i18nLocale, {
              hour: '2-digit',
              minute: '2-digit',
            }),
          })
        ) : (
          <>
            {t('autoSave.failed')}{' '}
            <button
              type="button"
              className="underline underline-offset-4"
              onClick={retryAutoSave}
            >
              {t('autoSave.retry')}
            </button>
          </>
        )}
      </>
    )

  const stepHeading = (
    <div className="expert-wizard-heading">
      <h1 ref={heading} tabIndex={-1} className="expert-wizard-heading-title">
        {t('journey.title')}
      </h1>
    </div>
  )

  // The portal layout already pads and caps the page width; content uses all of it, like other portal pages
  const widthCls = 'w-full'

  const content = (
    <div
      ref={mergeRefs(motionRef, scrollRevealRef)}
      className={`expert-application ea-page ${showWizard ? (step === PROFILE_STEP ? 'ea-profile-first' : step === DOCUMENTS_STEP ? 'ea-documents-step' : '') : ''} ${expertPageCls}`}
    >
      {/* ── Content (the Expert Portal layout owns <main>) ── */}
      <div className={`${widthCls} ${submitted ? 'expert-status-main' : ''}`}>
        {refreshFailed && (
          <p
            role="alert"
            className="bg-warning-soft text-warning mb-5 rounded-lg p-4 text-sm"
          >
            {t('gate1.refreshFailed')}
          </p>
        )}
        {!loading && !loadFailed && showWizard && (
          <>
            <div className="expert-personal-heading registration-page-heading expert-registration-title-row">
              {stepHeading}
              <HelpTip
                className="expert-registration-title-help"
                label={t('journey.title')}
              >
                {t('journey.help')}
              </HelpTip>
            </div>
            <RegistrationJourney
              phase={registrationPhase(application?.status)}
              attention={supplementing ? 'supplement' : undefined}
            />
            {supplementing && application && (
              <CaseDisclosure
                title={t('gate1.supplement.title')}
                defaultOpen
                className="mb-6"
              >
                <Gate1Requests application={application} />
              </CaseDisclosure>
            )}
          </>
        )}
        {import.meta.env.DEV &&
          import.meta.env.VITE_FIX06_IDENTITY === 'true' &&
          application?.status === 'DRAFT' &&
          step === DOCUMENTS_STEP && (
            <IdentityPreview
              key={application.id}
              application={application.id}
            />
          )}
        {loading || loadFailed ? (
          <section className="expert-wizard" aria-busy={loading}>
            {loading ? (
              <p role="status" className="text-ex-muted !mb-0">
                {t('page.loading')}
              </p>
            ) : (
              <div role="alert">
                <p>{t('messages.loadFailed')}</p>
                <button
                  type="button"
                  className="underline underline-offset-4"
                  onClick={() => void reload()}
                >
                  {t('page.retry')}
                </button>
              </div>
            )}
          </section>
        ) : !showWizard ? (
          <>
            <div className="expert-status-layout">
              <ApplicationStatus
                onRefresh={() => {
                  void Promise.allSettled([
                    reload(),
                    overview.refetch(),
                    ...(statusQualificationId ? [qualification.refetch()] : []),
                    ...(stage === 'approved'
                      ? [approvedContext.refetch()]
                      : []),
                  ])
                }}
                refreshing={
                  refreshing ||
                  overview.isFetching ||
                  qualification.isFetching ||
                  approvedContext.isFetching
                }
                stage={stage}
                approvedSetup={
                  stage === 'approved'
                    ? {
                        serviceCode: serviceStep?.service?.serviceCode ?? '',
                        context: approvedContext.data,
                        loading: approvedContext.isPending,
                        failed: approvedContext.isError,
                      }
                    : undefined
                }
                qualificationState={
                  statusQualificationId
                    ? {
                        id: statusQualificationId,
                        status: serviceStep!.service!.status!,
                        canRegister: serviceStep!.service!.canRegister,
                        reapplyDate:
                          qualification.data?.earliestReapplyAt ||
                          serviceStep?.service?.earliestReapplyAt
                            ? format.timestamp(
                                qualification.data?.earliestReapplyAt ??
                                  serviceStep!.service!.earliestReapplyAt!,
                                'Asia/Ho_Chi_Minh',
                                {
                                  day: '2-digit',
                                  month: '2-digit',
                                  year: 'numeric',
                                }
                              )
                            : null,
                        data: qualification.data,
                        loading: qualification.isPending,
                        failed: qualification.isError,
                      }
                    : undefined
                }
                serviceName={serviceStep?.service?.serviceName}
                eligibilityIssues={eligibilityIssues}
                reapplyAt={reapplyAt}
                decidedAt={decidedAt}
                decisionNote={decisionNote}
                rounds={application?.rounds}
                supplementDueAt={supplementDueAt}
                supplement={supplement}
                terminal={terminal}
                applicationStatus={application?.status}
                gate1={
                  application
                    ? {
                        application,
                        busy: submitting || refreshing,
                        onReapply: () => void startReapplication(),
                        qualificationHref: nextQualificationId
                          ? `/expert/qualifications/${encodeURIComponent(nextQualificationId)}`
                          : '/expert/qualifications',
                        onSupplement: openGate1Supplement,
                      }
                    : undefined
                }
                history={history}
                supplementFormProps={{
                  file: supplementFile,
                  progress: supplementProgress,
                  explanation,
                  submitting: lifecycleSubmitting,
                  onExplanationChange: setExplanation,
                  onFileChange: setSupplementFile,
                  onError: setLifecycleError,
                  onBack: cancelSupplement,
                  onSubmit: submitSupplement,
                }}
                // The reviewer asks for evidence: open on the documents step, the details stay one step back
                onRequestSupplement={openGate1Supplement}
              />
              <aside className="expert-status-profile">
                <div className="expert-status-profile-heading">
                  <FileText size={20} aria-hidden="true" />
                  <h3>{t('page.submitted')}</h3>
                  <HelpTip label={t('page.submitted')}>
                    {t('documents.countNote')}
                  </HelpTip>
                </div>
                <div className="expert-status-applicant">
                  {avatarPreview ? (
                    <img src={avatarPreview} alt="" />
                  ) : (
                    <span className="expert-status-avatar">
                      <UserRound size={26} aria-hidden="true" />
                    </span>
                  )}
                  <div>
                    <strong>{profile.name}</strong>
                    <span>{t('page.applicant')}</span>
                  </div>
                </div>
                <dl className="expert-status-facts">
                  <div>
                    <dt>
                      <Briefcase size={16} aria-hidden="true" />
                      {t('page.experience')}
                    </dt>
                    <dd>
                      {t('counts.years', {
                        years: profile.years
                          ? format.number(Number(profile.years))
                          : '—',
                      })}
                    </dd>
                  </div>
                  <div>
                    <dt>
                      <FileText size={16} aria-hidden="true" />
                      {t('portal.applicationDocuments')}
                    </dt>
                    <dd>
                      {t('counts.selected', {
                        count: Object.values(files).reduce(
                          (n, list) => n + list.length,
                          0
                        ),
                      })}
                    </dd>
                  </div>
                </dl>
              </aside>
              <details
                className="expert-status-dossier expert-pro-review motion-details"
                id="submitted-dossier"
              >
                <summary>
                  <span>{t('page.details')}</span>
                  <ChevronDown size={20} aria-hidden="true" />
                </summary>
                <RegistrationSummary
                  profile={profile}
                  avatarPreview={avatarPreview}
                  independent={independent}
                  fields={fields}
                  files={files}
                />
              </details>
            </div>
          </>
        ) : (
          /* ── Wizard: form beside its progress rail ── */
          <div className="expert-application-layout">
            <section
              className={`expert-wizard ${step === PROFILE_STEP ? 'expert-wizard-personal' : ''}`}
            >
              <form
                ref={formRef}
                noValidate
                onSubmit={advance}
                onBlurCapture={flushAutoSave}
              >
                <fieldset
                  disabled={submitting}
                  className="m-0 min-w-0 border-0 p-0"
                >
                  <div
                    ref={wizardBodyRef}
                    className="expert-wizard-body pt-4 pb-[30px]"
                    key={step}
                  >
                    {step === PROFILE_STEP && (
                      <ExpertProfileStep
                        heading={null}
                        profile={profile}
                        fields={fields}
                        cvFiles={files.CV ?? []}
                        minYearsExperience={application?.minYearsExperience}
                        uploadQuota={uploadQuota}
                        formErrors={formErrors}
                        avatar={avatar}
                        avatarPreview={avatarPreview}
                        onUpdate={(key, value) => {
                          update(key, value)
                          clearFormError(key)
                        }}
                        onCvFilesSelected={(f, replaceCvId) => chooseFiles('CV', f, replaceCvId)}
                        onRemoveCvFile={(i) => removeFile('CV', i)}
                        onAvatarChange={updateAvatar}
                        onError={setError}
                      />
                    )}
                    {step === DOCUMENTS_STEP && (
                      <SupportingDocuments
                        heading={null}
                        declarations={declarations}
                        agreed={agreed}
                        onAgreedChange={toggleAgreed}
                        requiredEvidence={application?.requiredEvidence ?? []}
                        requested={requested}
                        formErrors={formErrors}
                        activeCriterion={activeCriterion}
                        files={files}
                        uploadQuota={uploadQuota}
                        onCriterionSelect={setActiveCriterion}
                        onFilesSelected={chooseFiles}
                        onRemoveFile={removeFile}
                        identityPanel={
                          <IdentityDocuments
                            onError={setError}
                            application={application}
                            setApplication={setApplication}
                            disabled={
                              !!requested && !('Legal eligibility' in requested)
                            }
                            residenceRequested={
                              !!requested && 'Legal eligibility' in requested
                            }
                          />
                        }
                      />
                    )}
                    {step === REVIEW_STEP && (
                      <ReviewSubmit
                        profile={profile}
                        avatarPreview={avatarPreview}
                        independent={independent}
                        fields={fields}
                        files={files}
                        requiredEvidence={application?.requiredEvidence ?? []}
                        changesRequired={application?.changesRequired ?? []}
                        declarations={declarations}
                        agreed={agreed}
                        formErrors={formErrors}
                        onAgreedChange={toggleAgreed}
                        onEditStep={move}
                        supplement={
                          supplementing
                            ? {
                                note: supplementNote,
                                onNoteChange: setSupplementNote,
                                reviewerNote: decisionNote,
                              }
                            : undefined
                        }
                      />
                    )}
                  </div>
                  <WizardFooter
                    step={step}
                    supplementing={supplementing}
                    returnToReview={returnToReview}
                    submitting={submitting}
                    uploading={isUploading}
                    draftSaved={draftSaved}
                    status={autoSaveStatus}
                    onSaveDraft={saveDraft}
                    onBack={() => move(step - 1)}
                  />
                </fieldset>
              </form>
            </section>
            <ApplicationProgressRail
              steps={steps}
              step={step}
              furthest={furthest}
              onMove={move}
              missing={
                application
                  ? [
                      ...application.missingRequirements,
                      ...(declarations
                        .filter((d) => d.code === 'PROFESSIONAL_CONDUCT')
                        .every((d) => agreed.includes(d.code))
                        ? []
                        : ['commitments']),
                    ]
                  : null
              }
            />
          </div>
        )}
        {confirmingSubmission && showWizard && (
          <Modal
            title={t('wizard.confirmTitle')}
            onClose={cancelSubmission}
            size="md"
            bodyClassName="[&_h2]:font-sans [&_h2]:text-xl"
            footer={
              <>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={cancelSubmission}
                >
                  {t('wizard.keepEditing')}
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={confirmSubmission}
                >
                  {t(supplementing ? 'actions.resubmit' : 'actions.submit')}
                  <ChevronDown
                    size={16}
                    className="-rotate-90"
                    aria-hidden="true"
                  />
                </button>
              </>
            }
          >
            <p className="text-fg-strong my-5 text-sm leading-relaxed">
              {t('wizard.confirmBody')}
            </p>
          </Modal>
        )}
      </div>
    </div>
  )

  const failure = error || lifecycleError
  const success = application?.submittedAt && visibleNotice === t('wizard.submitted')
    ? ''
    : visibleNotice
  return (
    <RegistrationErrorContext.Provider value={setError}>
      {content}
      {(failure || success) && (
        <Toast
          message={failure ? errorToast(failure) : success}
          onDone={() => {
            setError(null)
            setLifecycleError(null)
            setNotice(null)
            setLifecycleNotice(null)
          }}
        />
      )}
    </RegistrationErrorContext.Provider>
  )
}
