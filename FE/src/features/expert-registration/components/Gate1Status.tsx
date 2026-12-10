import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { ArrowRight, ChevronDown } from 'lucide-react'
import { useFormatters } from '@/hooks/useFormatters'
import type { ExpertApplication } from '../api/applicationApi'
import { eligibilityCriterionKey } from '../constants'

export type Gate1State = 'waiting' | 'supplement' | 'failed' | 'passed'
export const gate1State = (status: string): Gate1State => status === 'NEED_MORE_INFORMATION' ? 'supplement' : status === 'NOT_ELIGIBLE' ? 'failed' : status === 'ELIGIBLE' ? 'passed' : 'waiting'

export interface Gate1StatusProps {
  application: ExpertApplication
  busy: boolean
  onSupplement: () => void
  onReapply: () => void
  qualificationHref?: string
}

export function Gate1Requests({ application }: { application: ExpertApplication }) {
  const { t } = useTranslation('expertRegistration')
  const state = gate1State(application.status)
  const issues = application.eligibility.filter((item) => item.result === (state === 'failed' ? 'FAIL' : 'NEED_MORE_INFORMATION'))
  return <>
    {application.decisionNote?.trim() && <div className="my-5 rounded-lg bg-accent-soft p-4"><h3 className="!mb-2 text-sm font-semibold">{t('gate1.reviewerNote')}</h3><p className="!mb-0 whitespace-pre-wrap break-words">{application.decisionNote}</p></div>}
    {issues.length > 0 ? <ul className="!my-5 list-none divide-y divide-border-subtle !p-0">{issues.map((item) => {
      const label = eligibilityCriterionKey(item.code)
      return <li key={item.code} className="py-3"><strong className="text-accent-text">{label ? t(label) : item.code}</strong>{item.note?.trim() && <p className="!mb-0 !mt-2 whitespace-pre-wrap break-words">{item.note}</p>}</li>
    })}</ul> : state !== 'passed' && !application.decisionNote?.trim() && <p>{t('gate1.noNote')}</p>}
  </>
}

/** Only applicant-visible review outcomes; no screening run or AI result is read here. */
export function Gate1Results({ application }: { application: ExpertApplication }) {
  const { t } = useTranslation('expertRegistration')
  if (!['NEED_MORE_INFORMATION', 'NOT_ELIGIBLE', 'ELIGIBLE'].includes(application.status)) return null
  const completed = application.eligibility.filter((item) => item.result === 'PASS' || item.result === 'NOT_APPLICABLE')
  if (!completed.length) return null
  return (
    <details className="motion-details mt-5 border-t border-border-subtle pt-4">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold [&::-webkit-details-marker]:hidden">
        {t('gate1.completed')}<ChevronDown size={17} aria-hidden="true" />
      </summary>
      <ul className="!m-0 list-none divide-y divide-border-subtle !p-0">
        {completed.map((item) => {
          const label = eligibilityCriterionKey(item.code)
          return <li key={item.code} className="py-3 text-sm"><div className="flex flex-wrap items-center justify-between gap-2"><strong>{label ? t(label) : item.code}</strong><span className="text-success">{t(item.result === 'NOT_APPLICABLE' ? 'gate1.notApplicable' : 'gate1.met')}</span></div>{item.note?.trim() && <p className="!mb-0 !mt-2 whitespace-pre-wrap break-words">{item.note}</p>}</li>
        })}
      </ul>
    </details>
  )
}

export function Gate1Status({ application, busy, onSupplement, onReapply, qualificationHref = '/expert/qualifications' }: Gate1StatusProps) {
  const { t } = useTranslation('expertRegistration')
  const format = useFormatters()
  const state = gate1State(application.status)
  const time = (value: string) => format.timestamp(value, 'Asia/Ho_Chi_Minh')
  const canReapply = state === 'failed' && (!application.earliestReapplyAt || Date.parse(application.earliestReapplyAt) <= Date.now())
  return (
    <>
      <p>{t(`gate1.${state}.next`)}</p>
      {state === 'waiting' ? application.submittedAt && (
        <dl className="mt-5 text-sm"><dt className="text-fg-muted">{t('gate1.submittedAt')}</dt><dd className="!ml-0 mt-1 font-semibold tabular-nums">{time(application.submittedAt)}</dd></dl>
      ) : (
        <>
          <Gate1Requests application={application} />
          {application.decidedAt && <p className="text-sm tabular-nums">{t('gate1.decidedAt', { date: time(application.decidedAt) })}</p>}
          {state === 'failed' && <div className="my-5 rounded-lg bg-sunken p-4 text-sm">{application.earliestReapplyAt && <p className="!mb-2 font-semibold tabular-nums">{t('gate1.reapplyFrom', { date: time(application.earliestReapplyAt) })}</p>}<p className="!mb-0">{t(canReapply ? 'gate1.failed.canReapply' : 'gate1.failed.wait')}</p></div>}
          {state === 'supplement' && !application.canSupplement && <p role="status">{t('gate1.supplement.unavailable')}</p>}
          <div className="mt-5 flex justify-end">
            {state === 'supplement' && <button type="button" className="btn btn-primary" disabled={busy || !application.canSupplement} onClick={onSupplement}>{t('gate1.supplement.action')}<ArrowRight size={16} aria-hidden="true" /></button>}
            {state === 'failed' && canReapply && <button type="button" className="btn btn-primary" disabled={busy} onClick={onReapply}>{t(busy ? 'gate1.preparingDraft' : 'gate1.failed.action')}<ArrowRight size={16} aria-hidden="true" /></button>}
            {state === 'passed' && <Link className="btn btn-primary no-underline" to={qualificationHref}>{t('gate1.passed.action')}<ArrowRight size={16} aria-hidden="true" /></Link>}
          </div>
          <Gate1Results application={application} />
        </>
      )}
    </>
  )
}
