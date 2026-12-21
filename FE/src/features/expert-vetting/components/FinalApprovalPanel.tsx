import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { Modal } from '@/components/ui/feedback/modal'
import { ServiceAccessDialog } from './ServiceAccessDialog'
import { formatDate } from '../utils/applications'
import type {
  FinalApprovalDecision,
  QualificationDetail,
  ServiceAccessAction,
} from '../types'

interface FinalApprovalPanelProps {
  detail: QualificationDetail
  /** Readable name; the profile falls back to an id when the expert has none */
  expertName: string
  /** The signed-in admin passed Gate 2 for this qualification (BR-E33) */
  isGate2Reviewer: boolean
  submitting: boolean
  onDecide: (
    decision: FinalApprovalDecision,
    note: string
  ) => Promise<unknown> | void
  onAccess: (
    action: ServiceAccessAction,
    note: string
  ) => Promise<unknown> | void
}

/* System Admin actions: final approval of the Gate 2 result, then suspending or reinstating the service */
export function FinalApprovalPanel({
  detail,
  expertName,
  isGate2Reviewer,
  submitting,
  onDecide,
  onAccess,
}: FinalApprovalPanelProps) {
  const { t } = useTranslation(['admin', 'common', 'reviewer'])
  const [note, setNote] = useState('')
  const [tried, setTried] = useState(false)
  // Every decision here is confirmed first: approve opens the service, return undoes the Gate 2 result
  const [confirming, setConfirming] = useState<FinalApprovalDecision | null>(
    null
  )
  const [accessAction, setAccessAction] = useState<ServiceAccessAction | null>(
    null
  )
  const [now] = useState(() => Date.now())
  const noteMissing = tried && !note.trim()
  const approval = detail.canFinalApprove
  const access = detail.canSuspend || detail.canReinstate
  const locked = submitting || (approval && isGate2Reviewer)
  const due = approval ? detail.finalApprovalDueAt : null
  const overdue = !!due && new Date(due).getTime() < now
  // The confirm dialog restates both gate results, so the admin approves what they saw
  const gate1 = detail.profile.eligibility
  const gate1Pass = gate1.filter(
    (c) => c.result === 'PASS' || c.result === 'NOT_APPLICABLE'
  ).length
  const gate2Pass = detail.competencies.filter((c) => c.result === 'PASS').length

  if (!approval && !access)
    return (
      <section className="paper p-5 md:p-6">
        <h2 className="text-h2">{t('finalApproval.panelTitle')}</h2>
        <p className="text-fg-muted mt-2 text-sm">
          {t('finalApproval.notPending')}
        </p>
      </section>
    )

  return (
    <section className="paper p-5 md:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-h2">
          {approval
            ? t('finalApproval.panelTitle')
            : t('finalApproval.accessTitle')}
        </h2>
        <HelpTip label={t('finalApproval.helpLabel')}>
          {approval
            ? t('finalApproval.intro')
            : detail.canSuspend
              ? t('finalApproval.suspendIntro')
              : t('finalApproval.reinstateIntro')}
        </HelpTip>
        {due && (
          <span
            className={`rounded-control ml-auto px-2 py-0.5 text-sm font-semibold ${overdue ? 'bg-danger/10 text-danger' : 'bg-sunken text-fg-strong'}`}
          >
            <span className="sr-only">{t('finalApproval.dueLabel')}: </span>
            {overdue ? `${t('finalApproval.overdue')} · ` : ''}
            {t('finalApproval.dueOn', { date: formatDate(due) })}
          </span>
        )}
      </div>
      {approval && isGate2Reviewer && (
        <p
          role="status"
          className="bg-warning-soft text-warning rounded-surface mt-3 p-3 text-sm"
        >
          {t('finalApproval.sameReviewer')}
        </p>
      )}
      {/* Suspending and reinstating ask for their reason in the confirmation */}
      {approval && (
        <>
          <label className="mt-4 flex flex-col gap-2 text-sm font-semibold">
            {t('finalApproval.noteLabel')}
            <textarea
              rows={3}
              maxLength={2000}
              value={note}
              disabled={locked}
              aria-invalid={noteMissing}
              aria-describedby={noteMissing ? 'final-note-error' : undefined}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t('finalApproval.notePlaceholder')}
              className="border-border-control rounded-control shadow-control bg-paper placeholder:text-fg-muted aria-[invalid=true]:border-danger resize-y border px-3 py-2 text-base font-normal"
            />
          </label>
          {noteMissing && (
            <p id="final-note-error" role="alert" className="text-danger mt-1 text-sm">
              {t('competency.errors.FINAL_APPROVAL_NOTE_REQUIRED')}
            </p>
          )}
        </>
      )}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        {approval && (
          <>
            <button
              type="button"
              disabled={locked}
              onClick={() => {
                // Returning needs a reason; approving does not
                setTried(true)
                if (note.trim()) setConfirming('RETURN_FOR_REVIEW')
              }}
              className="btn btn-press btn-secondary"
            >
              {t('finalApproval.return')}
            </button>
            <button
              type="button"
              disabled={locked}
              onClick={() => {
                  setTried(false)
                  setConfirming('APPROVE')
                }}
              className="btn btn-press btn-primary"
            >
              {t('finalApproval.approve')}
            </button>
          </>
        )}
        {detail.canSuspend && (
          <button
            type="button"
            disabled={locked}
            onClick={() => setAccessAction('SUSPEND')}
            className="btn btn-press btn-danger"
          >
            {t('finalApproval.suspend')}
          </button>
        )}
        {detail.canReinstate && (
          <button
            type="button"
            disabled={locked}
            onClick={() => setAccessAction('REINSTATE')}
            className="btn btn-press btn-primary"
          >
            {t('finalApproval.reinstate')}
          </button>
        )}
      </div>
      {confirming && (
        <Modal
          title={
            confirming === 'APPROVE'
              ? t('finalApproval.confirmApproveTitle', {
                  service: detail.serviceName,
                })
              : t('finalApproval.confirmReturnTitle', {
                  service: detail.serviceName,
                })
          }
          description={
            confirming === 'APPROVE'
              ? t('finalApproval.confirmApproveBody', {
                  name: expertName,
                  service: detail.serviceName,
                })
              : t('finalApproval.confirmReturnBody')
          }
          onClose={() => setConfirming(null)}
          preventClose={submitting}
          footer={
            <>
              <button
                type="button"
                autoFocus
                onClick={() => setConfirming(null)}
                disabled={submitting}
                className="btn btn-press btn-secondary"
              >
                {t('common:actions.cancel')}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={async () => {
                  try {
                    await onDecide(confirming, note)
                  } finally {
                    setConfirming(null)
                  }
                }}
                className="btn btn-press btn-primary"
              >
                {confirming === 'APPROVE'
                  ? t('finalApproval.approve')
                  : t('finalApproval.return')}
              </button>
            </>
          }
        >
          <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-fg-muted">{t('reviewer:recordReference')}</dt>
            <dd className="text-fg-strong break-all">#{detail.id.slice(0, 8).toUpperCase()}</dd>
            <dt className="text-fg-muted">{t('finalApproval.gate1')}</dt>
            <dd className="num text-fg-strong">
              {gate1.length
                ? t('finalApproval.gateResult', {
                    passed: gate1Pass,
                    total: gate1.length,
                  })
                : '—'}
            </dd>
            <dt className="text-fg-muted">{t('finalApproval.gate2')}</dt>
            <dd className="num text-fg-strong">
              {detail.competencies.length
                ? t('finalApproval.gateResult', {
                    passed: gate2Pass,
                    total: detail.competencies.length,
                  })
                : '—'}
            </dd>
          </dl>
          {note.trim() && (
            <div className="bg-sunken rounded-surface mt-4 p-3 text-sm">
              <div className="text-fg-strong font-semibold">
                {t('finalApproval.confirmNote')}
              </div>
              <p className="mt-1 break-words whitespace-pre-wrap">{note}</p>
            </div>
          )}
        </Modal>
      )}
      {accessAction && (
        <ServiceAccessDialog
          action={accessAction}
          expertName={expertName}
          serviceName={detail.serviceName}
          onConfirm={(text) => onAccess(accessAction, text)}
          onClose={() => setAccessAction(null)}
        />
      )}
    </section>
  )
}
