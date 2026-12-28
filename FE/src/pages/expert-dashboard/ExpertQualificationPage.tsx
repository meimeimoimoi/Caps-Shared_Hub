import { useRef, useState } from 'react'
import { PageHeader } from '@/components/ui/layout/page-header'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { Link, useParams } from 'react-router-dom'
import { RegistrationJourney } from '@/features/expert-registration/components/RegistrationJourney'
import { registrationPhase } from '@/features/expert-registration/constants'
import { useTranslation } from 'react-i18next'
import { FileText, Link2, RefreshCw, Check, Clock3, CalendarDays, Eye, LockKeyhole } from 'lucide-react'
import { ApiError } from '@/lib/api-client'
import { Button } from '@/components/ui/actions/button'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { useExpertPresentation } from '@/features/expert-dashboard/hooks/useExpertPresentation'
import {
  COMPETENCY_CODES,
  CompetencyEvidenceStep,
  ServiceNextSteps,
  openOwnFile,
  useQualification,
  type QualificationFile,
} from '@/features/expert-qualifications'

import { applicantQualificationHistory, isQualificationUnderReview, supplementBlocker } from '@/features/expert-qualifications/constants'

type CompetencyCode = (typeof COMPETENCY_CODES)[number]
const isCompetencyCode = (code: string): code is CompetencyCode =>
  (COMPETENCY_CODES as readonly string[]).includes(code)

const ACTION_ERRORS = [
  'EVIDENCE_REQUIRED',
  'EVIDENCE_TOO_LARGE',
  'EVIDENCE_INVALID_TYPE',
  'EVIDENCE_LIMIT',
  'EVIDENCE_LOCKED',
  'QUALIFICATION_LOCKED',
  'SUPPLEMENT_EMPTY',
  'EMAIL_NOT_VERIFIED',
  'NEW_EVIDENCE_REQUIRED',
  'EVIDENCE_INVALID_URL',
  'EVIDENCE_NOT_FOUND',
  'EVIDENCE_COMPETENCY_REQUIRED',
  'INVALID_COMPETENCY_CODE',
  'COMPETENCY_DESCRIPTION_TOO_LONG',
  'COMPETENCY_EVIDENCE_MISSING',
  'COMPETENCY_NEW_EVIDENCE_REQUIRED',
  'EVIDENCE_DUPLICATE',
  'COMPETENCY_NOT_REQUESTED',
  'APPLICANT_HAS_OPEN_CASES',
  'OPEN_CASES_UNAVAILABLE',
] as const
type ActionError = (typeof ACTION_ERRORS)[number]
const isActionError = (code?: string): code is ActionError =>
  (ACTION_ERRORS as readonly (string | undefined)[]).includes(code)

/** One competency assessment: evidence by competency while preparing or supplementing, results and history */
export default function ExpertQualificationPage() {
  const { t } = useTranslation('expert')
  const { t: registrationT } = useTranslation('expertRegistration')
  const display = useExpertPresentation()
  const { id = '' } = useParams()
  const q = useQualification(id)
  const supplementLock = useRef(false)
  const [editorState, setEditorState] = useState({ dirty: false, pending: false })
  const [note, setNote] = useState('')
  const [preparationStarted, setPreparationStarted] = useState(false)
  const [message, setMessage] = useState<{
    tone: 'ok' | 'error'
    text: string
  } | null>(null)
  const data = q.data
  const time = (at: string) =>
    display.timestamp(at, 'Asia/Ho_Chi_Minh', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
  const competencyName = (code: string) =>
    isCompetencyCode(code) ? t(`qualifications.competencies.${code}`) : code
  const fail = (e: unknown) =>
    setMessage({
      tone: 'error',
      text:
        e instanceof ApiError && isActionError(e.code)
          ? t(`qualifications.errors.${e.code}`)
          : t('qualifications.errors.failed'),
    })

  if (!data)
    return (
      <>
        {q.isLoading ? (
          <p className="text-sm" role="status">
            {t('qualifications.loading')}
          </p>
        ) : (
          <EmptyState title={t('qualifications.notFound')} />
        )}
      </>
    )

  // Open a blank tab first so the browser does not block the popup after the download
  const open = (evidenceId: string) => {
    const win = window.open('', '_blank')
    openOwnFile(evidenceId)
      .then((blob) => {
        if (!win) throw new Error('blocked')
        win.location.href = URL.createObjectURL(blob)
      })
      .catch(() => {
        win?.close()
        setMessage({ tone: 'error', text: t('qualifications.errors.open') })
      })
  }
  // A link opens directly; a file is downloaded through the expert's own file endpoint
  const openEvidence = (e: QualificationFile) => {
    if (e.sourceUrl && /^https?:\/\//i.test(e.sourceUrl))
      window.open(e.sourceUrl, '_blank', 'noopener,noreferrer')
    else open(e.id)
  }
  const tiedNames = (evidenceId: string) =>
    data.submitted
      .filter((s) => s.evidenceIds.includes(evidenceId))
      .map((s) => competencyName(s.code))
      .join(', ')
  const supplement = () => {
    if (supplementLock.current || supplementBlocker(data, note, editorState.dirty, busy || editorState.pending)) return
    supplementLock.current = true
    setMessage(null)
    q.supplement.mutate(note, {
      onSuccess: () => {
        setNote('')
        setMessage({ tone: 'ok', text: t('qualifications.supplemented') })
      },
      onError: fail,
      onSettled: () => { supplementLock.current = false },
    })
  }
  const issues = data.competencies.filter((c) => c.result !== 'PASS')
  const needsInfo = data.status === 'NEED_MORE_INFORMATION'
  const preparing = data.status === 'PREPARING'
  // Gate 2 and final approval read as one review to the expert; evidence is locked meanwhile (D4, D5)
  const underReview = isQualificationUnderReview(data.status)
  const busy = q.upload.isPending || q.remove.isPending || q.supplement.isPending || q.addLink.isPending || q.tie.isPending || q.describe.isPending || q.submit.isPending

  const blocker = supplementBlocker(data, note, editorState.dirty, busy || editorState.pending)
  const history = applicantQualificationHistory(data)

  const preparationStep = data.canSubmit ? 2 : preparationStarted || data.evidence.some((file) => file.code === 'COMPETENCY') ? 1 : 0
  const goToPreparationStep = (index: number) => {
    if (index === 1) setPreparationStarted(true)
    const target = document.getElementById(['qualification-competencies', 'qualification-evidence-editor', 'qualification-submit'][index])
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }

  return (
    <div className="eq-page mx-auto max-w-[1360px] [&_h1]:font-sans [&_h1]:text-[30px]! max-sm:[&_h1]:text-[27px]! [&_h2]:font-sans [&_h2]:text-[17px]! [&_h3]:font-sans">
      <PageHeader
        className="mb-6"
        title={registrationT('journey.title')}
        help={data.serviceName}
        badge={
          <span className={`inline-flex rounded-md px-2.5 py-1.5 text-xs font-semibold ${data.status === 'APPROVED_FOR_SERVICE' ? 'bg-success-soft text-success' : data.status === 'FAIL' || data.status === 'SUSPENDED' ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning'}`}>
            {display.qualification(data.status)}
          </span>
        }
        actions={<button type="button" onClick={() => void q.refetch()} disabled={q.isFetching || busy} aria-busy={q.isFetching} className="btn btn-secondary min-w-[144px]"><RefreshCw size={16} aria-hidden="true" className={q.isFetching ? 'ep-spin' : ''} />{t(q.isFetching ? 'refreshingOverview' : 'refresh')}</button>}
      />

      <RegistrationJourney phase={registrationPhase('ELIGIBLE', data.status)} qualificationId={data.id} attention={data.status === 'NEED_MORE_INFORMATION' ? 'supplement' : data.status === 'FAIL' ? 'failed' : data.status === 'SUSPENDED' ? 'suspended' : undefined} />
      <div className="mb-4"><Link to="/expert/application" className="inline-flex min-h-11 items-center text-sm font-semibold text-accent-text hover:underline">{registrationT('journey.overview')}</Link></div>

      {message && (
        <p
          role={message.tone === 'error' ? 'alert' : 'status'}
          className={`mt-4 rounded-lg p-3 text-sm ${message.tone === 'error' ? 'bg-[var(--ep-danger-bg)] text-[var(--ep-danger)]' : 'bg-[var(--ep-success-bg)] text-[var(--ep-success)]'}`}
        >
          {message.text}
        </p>
      )}

      {preparing && <section className="rounded-xl border border-border-subtle bg-paper p-5 sm:p-6">
        <div className="mb-5 flex items-center gap-2"><h2 className="font-semibold">{t('qualificationFlow.howTo')}</h2><HelpTip label={t('qualificationFlow.howTo')}>{t('qualificationFlow.minimum')}</HelpTip></div>
        <ol className="grid gap-0 md:grid-cols-3">
          {(['choose', 'attach', 'send'] as const).map((step, index) => <li key={step} aria-current={index === preparationStep ? 'step' : undefined} className="relative flex min-w-0 items-start gap-3 pb-6 last:pb-0 md:flex-col md:items-center md:px-3 md:pb-0 md:text-center">
            {index < 2 && <span aria-hidden="true" className={`absolute top-9 bottom-0 left-[17px] w-0.5 md:top-[17px] md:bottom-auto md:left-[calc(50%+22px)] md:h-0.5 md:w-[calc(100%-44px)] ${index < preparationStep ? 'bg-success/50' : 'bg-border-subtle'}`} />}
            <button type="button" onClick={() => goToPreparationStep(index)} aria-label={t(`qualificationFlow.steps.${step}`)} className={`relative z-[1] grid size-9 shrink-0 place-items-center rounded-full text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent ${index < preparationStep ? 'bg-success text-white' : index === preparationStep ? 'bg-accent text-on-accent ring-4 ring-accent-soft' : 'border border-border-subtle bg-paper text-fg-muted hover:border-accent'}`}>
              {index < preparationStep ? <Check size={18} aria-hidden="true" /> : index + 1}
            </button>
            <div className="flex items-center gap-2 pt-2 md:pt-3"><button type="button" onClick={() => goToPreparationStep(index)} className={`text-sm underline-offset-4 hover:underline ${index === preparationStep ? 'font-semibold text-accent-text' : index < preparationStep ? 'font-medium text-fg-strong' : 'text-fg-muted'}`}>{t(`qualificationFlow.steps.${step}`)}</button><HelpTip label={t(`qualificationFlow.steps.${step}`)}>{t(`qualificationFlow.guide.${step}`)}</HelpTip></div>
          </li>)}
        </ol>
      </section>}

      {!preparing && <section className="mt-6 rounded-xl border border-border-subtle bg-paper p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <h2 className="font-semibold text-fg-strong">{display.qualification(data.status)}</h2>
          <HelpTip label={t('qualifications.statusTitle')}>{data.awaitsNewEvidence ? t('qualifications.newEvidenceRequired') : t(`qualifications.statusHelp.${data.status}`)}</HelpTip>
        </div>
        <dl className="mt-5 grid gap-4 sm:grid-cols-2">
          <div className="flex items-start gap-3 rounded-lg bg-sunken p-4"><CalendarDays size={19} aria-hidden="true" className="mt-0.5 shrink-0 text-fg-muted" /><div><dt className="text-sm text-fg-muted">{t('qualificationReview.submitted')}</dt><dd className="mt-1 text-sm font-semibold text-fg-strong tabular-nums">{time(data.submittedAt)}</dd></div></div>
          {underReview && data.expectedResultBy && <div className="flex items-start gap-3 rounded-lg bg-accent-soft p-4"><Clock3 size={19} aria-hidden="true" className="mt-0.5 shrink-0 text-accent-text" /><div><dt className="text-sm text-accent-text">{t('qualificationReview.expected')}</dt><dd className="mt-1 text-sm font-semibold text-fg-strong tabular-nums">{display.timestamp(data.expectedResultBy, 'Asia/Ho_Chi_Minh', { day: '2-digit', month: '2-digit', year: 'numeric' })}</dd></div></div>}
        </dl>
        {underReview && <div className="mt-4 flex items-center gap-2 text-sm text-fg-muted"><LockKeyhole size={15} aria-hidden="true" />{t('qualificationFlow.lockNotice')}</div>}
        {data.earliestReapplyAt && (
          <p className="mt-2 text-sm">
            {t('qualifications.reapplyFrom', {
              date: time(data.earliestReapplyAt),
            })}
          </p>
        )}
        {!underReview && data.decisionNote && (
          <p className="mt-2 text-sm whitespace-pre-line">
            {data.decisionNote}
          </p>
        )}
        {!underReview && data.competencies.length > 0 && (
          <ul className="mt-4 divide-y divide-[var(--ep-line)] text-sm">
            {(needsInfo ? issues : data.competencies).map((c) => (
              <li key={c.code} className="py-2.5">
                <div className="flex justify-between gap-4">
                  <span className="text-[var(--ep-ink)]">
                    {competencyName(c.code)}
                  </span>
                  <span
                    className={`shrink-0 font-semibold ${c.result === 'FAIL' ? 'text-[var(--ep-danger)]' : c.result === 'NEED_MORE_INFORMATION' ? 'text-[var(--ep-warning)]' : 'text-[var(--ep-success)]'}`}
                  >
                    {t(`qualifications.results.${c.result}`)}
                  </span>
                </div>
                {c.note && (
                  // Reviewer reasons must stay readable, not muted, when a criterion is returned
                  <p
                    className={`mt-1 whitespace-pre-line ${c.result === 'PASS' || !c.result ? 'text-[var(--ep-muted)]' : 'border-l-2 border-[var(--ep-warning)] pl-3 text-[var(--ep-ink)]'}`}
                  >
                    {c.note}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>}

      {data.status === 'APPROVED_FOR_SERVICE' && (
        <ServiceNextSteps serviceCode={data.serviceCode} />
      )}

      {preparing || needsInfo ? (
        <CompetencyEvidenceStep
          key={data.id}
          data={data}
          onReadinessChange={setEditorState}
          onCompetencySelected={() => setPreparationStarted(true)}
          upload={q.upload}
          tie={q.tie}
          describe={q.describe}
          remove={q.remove}
          submit={
            preparing
              ? {
                  isPending: q.submit.isPending,
                  mutateAsync: () =>
                    q.submit.mutateAsync().then(() =>
                      setMessage({ tone: 'ok', text: t('qualifications.evidence.submitted') })
                    ),
                }
              : undefined
          }
          onOpen={openEvidence}
          onError={(e) => {
            setMessage(null)
            fail(e)
          }}
        />
      ) : (
        <section className="mt-6 rounded-xl border border-border-subtle bg-paper p-5 sm:p-6">
          <div className="flex items-center gap-1.5">
            <h2 className="font-semibold text-[var(--ep-ink)]">
              {t('qualificationReview.evidenceTitle')}
            </h2>
            <span className="rounded-md bg-sunken px-2 py-1 text-xs font-medium text-fg-muted tabular-nums">{data.evidence.filter((file) => file.code === 'COMPETENCY').length}</span>
            {underReview && (
              <HelpTip label={t('qualificationReview.evidenceTitle')}>
                {t('qualifications.lockedHelp')}
              </HelpTip>
            )}
          </div>
          <ul className="mt-3 divide-y divide-[var(--ep-line)] text-sm">
            {data.evidence
              .filter((e) => e.code === 'COMPETENCY')
              .map((e) => (
                <li key={e.id} className="flex min-w-0 items-center gap-3 py-3">
                  <button
                    type="button"
                    onClick={() => openEvidence(e)}
                    className="group inline-flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left text-sm font-medium text-fg-strong hover:text-accent-text"
                  >
                    {e.sourceUrl ? <Link2 size={15} aria-hidden="true" /> : <FileText size={15} aria-hidden="true" />}
                    <span className="truncate" title={e.sourceUrl || e.fileName}>{e.sourceUrl || e.fileName}</span><Eye size={17} aria-hidden="true" className="ml-auto shrink-0 text-fg-muted group-hover:text-accent-text" />
                  </button>
                  {tiedNames(e.id) && (
                    <HelpTip label={t('qualifications.evidence.tiedTo')}>{tiedNames(e.id)}</HelpTip>
                  )}
                </li>
              ))}
          </ul>
        </section>
      )}

      {needsInfo && (
        <section className="mt-6 rounded-xl border border-border-subtle bg-paper p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold text-[var(--ep-ink)]">
              {t('qualifications.supplementTitle')}
            </h2>
            {data.rounds.used > 0 && (
              <span className="rounded bg-[var(--ep-bg)] px-1.5 py-0.5 text-xs text-[var(--ep-muted)] tabular-nums">
                {t('qualifications.rounds', { used: data.rounds.used, max: data.rounds.max })}
              </span>
            )}
          </div>
          {issues.length > 0 && (
            // Say up front which criteria the new evidence must cover
            <p className="mt-3 text-sm">
              {t('qualifications.supplementFor', {
                list: issues.map((c) => competencyName(c.code)).join(', '),
              })}
            </p>
          )}
          <label className="mt-3 flex flex-col gap-2 text-sm font-semibold">
            {t('qualifications.supplementNote')}
            <textarea
              rows={3}
              maxLength={2000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="resize-y rounded-lg border border-[var(--ep-border)] bg-[var(--ep-bg)] px-3 py-2 font-normal"
            />
          </label>
          {!data.canSupplement && (
            <p className="mt-2 text-sm text-[var(--ep-warning)]">
              {t('qualifications.errors.EMAIL_NOT_VERIFIED')}
            </p>
          )}
          {blocker && <p role="status" className="mt-3 text-sm text-fg-muted">{t(`gate2Ux.blockers.${blocker}`)}</p>}
          <div className="mt-4 flex justify-end">
            <Button
              className="min-h-11"
              disabled={!!blocker}
              onClick={supplement}
            >
              {t('qualifications.supplementSubmit')}
            </Button>
          </div>
        </section>
      )}

      {history.length > 0 && (
      <details className="motion-details mt-6 rounded-xl border border-border-subtle bg-paper p-5 sm:p-6">
        <summary className="cursor-pointer font-semibold text-fg-strong">
          {t('qualifications.historyTitle')}
        </summary>
        <ol className="mt-4 divide-y divide-border-subtle text-sm">
          {[...history].reverse().map((h, i) => (
            <li key={`${h.at}-${h.toStatus}-${i}`} className="grid items-start gap-x-6 gap-y-2 py-3 first:pt-0 last:pb-0 sm:grid-cols-[180px_minmax(0,1fr)]">
              <time dateTime={h.at} className="inline-flex items-center gap-2 py-1 text-fg-muted tabular-nums whitespace-nowrap">
                <span>{display.timestamp(h.at, 'Asia/Ho_Chi_Minh', { day: '2-digit', month: '2-digit', year: 'numeric' })}</span>
                <span aria-hidden="true">·</span>
                <span>{display.timestamp(h.at, 'Asia/Ho_Chi_Minh', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}</span>
              </time>
              <div className="min-w-0 space-y-2">
                <span className={`inline-flex rounded-md px-2.5 py-1 text-xs font-semibold ${h.toStatus === 'APPROVED_FOR_SERVICE' ? 'bg-success-soft text-success' : h.toStatus === 'FAIL' || h.toStatus === 'SUSPENDED' ? 'bg-danger-soft text-danger' : h.toStatus === 'PREPARING' ? 'bg-sunken text-fg-muted' : 'bg-warning-soft text-warning'}`}>
                  {display.qualification(h.toStatus)}
                </span>
                {h.note && <p className="text-sm leading-relaxed whitespace-pre-wrap break-words text-fg-strong!">{h.note}</p>}
              </div>
            </li>
          ))}
        </ol>
      </details>
      )}
    </div>
  )
}
