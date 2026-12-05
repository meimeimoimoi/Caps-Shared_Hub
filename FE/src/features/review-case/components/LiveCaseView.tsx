import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { ArrowLeft, CircleAlert, Flag, SearchX } from 'lucide-react'
import { DecisionBar } from '@/components/ui/actions/decision-bar'
import { Toast } from '@/components/ui/feedback/toast'
import { StatusRail } from '@/components/ui/navigation/status-rail'
import { useAuthStore } from '@/features/auth'
import {
  createCasePayment,
  openCaseDispute,
  reportCaseExpert,
  reviewCaseActions,
} from '../api/reviewCaseApi'
import { TopupDialog } from '@/features/credits/components/TopupDialog'
import { useCaseError, useCaseRun, useLiveCase } from '../hooks/useReviewCases'
import { ExtensionStatus } from './CaseExtension'
import type { CaseStatus } from '../types'
import { useCaseFormat } from '../ui'
import { CaseAside } from './CaseAside'
import { CaseAttachments } from './CaseAttachments'
import { RevisedContentView } from './RevisedContentView'
import { CaseChat } from './CaseChat'
import {
  AcceptDialog,
  ChallengeDialog,
  EarlyCancelDialog,
  ReportDialog,
} from './CaseDialogs'
import { CasePanel, type PanelActions } from './CasePanel'
import { ReviewResultView } from './ReviewResultView'
import { SettlementReceipt } from './SettlementReceipt'

// The client pays first, then the expert answers: the reverse of the demo's order
const RAIL = ['payment', 'accept', 'review', 'acceptance'] as const
const RAIL_STEP: Partial<Record<CaseStatus, number>> = {
  AWAITING_PAYMENT: 0,
  CANCELLED_UNPAID: 0,
  PENDING_EXPERT_RESPONSE: 1,
  DECLINED_BY_EXPERT: 1,
  EXPERT_RESPONSE_TIMEOUT: 1,
  WITHDRAWN: 1,
  IN_REVIEW: 2,
  AWAITING_USER_INFORMATION: 2,
  TERMINATED: 2,
  AWAITING_ACCEPTANCE: 3,
  DISPUTED: 3,
  COMPLETED: 4,
  RESOLVED: 4,
}
const CHAT_STATUSES: CaseStatus[] = [
  'IN_REVIEW',
  'AWAITING_USER_INFORMATION',
  'AWAITING_ACCEPTANCE',
]
const UPLOAD_STATUSES: CaseStatus[] = [...CHAT_STATUSES, 'DISPUTED']
// Before payment no expert has worked on the case, so there is nobody to report
const REPORT_HIDDEN: CaseStatus[] = ['AWAITING_PAYMENT', 'CANCELLED_UNPAID']

/** The client's page of a real case: every action goes to the workflow API. */
export function LiveCaseView({ caseId }: { caseId: string }) {
  const { t } = useTranslation(['reviewCase', 'common'])
  const f = useCaseFormat()
  const userId = useAuthStore((s) => s.user?.id)
  const {
    dto,
    view: c,
    isPending,
    notFound,
    isError,
    refetch,
  } = useLiveCase(caseId)
  const { run, busy } = useCaseRun()
  const toMessage = useCaseError()
  // Booking sends the client here with state.pay to show the payment QR straight away
  const openPay = Boolean(
    (useLocation().state as { pay?: boolean } | null)?.pay
  )
  const [dialog, setDialog] = useState<
    'accept' | 'earlyCancel' | 'report' | 'reportExpert' | 'pay' | null
  >(openPay ? 'pay' : null)
  const [toast, setToast] = useState<string | null>(null)
  const expire = useCallback(() => void refetch(), [refetch])

  useEffect(() => {
    // Clients know a case by its title; the internal code never shows in the UI
    document.title = `${c?.title || t('pageTitle')} | Shared Hub`
  }, [c?.title, t])

  if (isPending)
    return (
      <div role="status" aria-label={t('common:loading')} className="space-y-4">
        <span className="bg-sunken block h-8 w-1/3 rounded motion-safe:animate-pulse" />
        <span className="bg-sunken block h-48 w-full rounded motion-safe:animate-pulse" />
      </div>
    )

  if (!c || !dto)
    return (
      <div className="paper mx-auto max-w-lg p-8 text-center">
        {notFound || !isError ? (
          <SearchX
            size={28}
            aria-hidden="true"
            className="text-fg-muted mx-auto"
          />
        ) : (
          <CircleAlert
            size={28}
            aria-hidden="true"
            className="text-danger mx-auto"
          />
        )}
        <h1 className="text-h2 mt-4 font-serif">
          {notFound ? t('notFound.title') : t('errors.failed')}
        </h1>
        {notFound && <p className="text-fg-muted mt-2">{t('notFound.body')}</p>}
        <div className="mt-6 flex justify-center gap-2">
          {!notFound && (
            <button
              type="button"
              onClick={expire}
              className="btn btn-secondary"
            >
              {t('retry')}
            </button>
          )}
          <Link to="/cases" className="btn btn-secondary">
            {t('nav.cases')}
          </Link>
        </div>
      </div>
    )

  // A notification or a shared link can bring the case's expert here
  if (dto.requesterUserId !== userId)
    return <Navigate to={`/expert/cases/${caseId}`} replace />

  const perform = (
    action: () => Promise<unknown>,
    toastKey:
      | 'paid'
      | 'answered'
      | 'accepted'
      | 'disputed'
      | 'withdrawn'
      | 'rated'
      | 'cancelledEarly'
      | 'disputeWithdrawn'
      | 'extensionAccepted'
      | 'extensionDeclined'
      | 'expertReported'
  ) =>
    run(action, {
      onSuccess: () => {
        setDialog(null)
        setToast(t(`toast.${toastKey}`))
      },
      onError: (e) => {
        setDialog(null)
        setToast(toMessage(e))
      },
    })

  const actions: PanelActions = {
    busy,
    pay: () => setDialog('pay'),
    answer: (text) =>
      perform(
        () => reviewCaseActions.provideInformation(caseId, text),
        'answered'
      ),
    expire,
    requestEarlyCancel: () => setDialog('earlyCancel'),
    rate: (stars, comment) =>
      perform(() => reviewCaseActions.rate(caseId, stars, comment), 'rated'),
    withdrawDispute: () =>
      perform(
        () => reviewCaseActions.withdrawDispute(caseId),
        'disputeWithdrawn'
      ),
  }

  return (
    <>
      <nav
        aria-label="Breadcrumb"
        className="text-fg-muted mb-6 flex items-center gap-2 text-sm"
      >
        <Link
          to="/cases"
          className="hover:text-fg-strong inline-flex items-center gap-1.5"
        >
          <ArrowLeft size={15} aria-hidden="true" />
          {t('nav.cases')}
        </Link>
        <span aria-hidden="true">/</span>
        <span
          aria-current="page"
          className="text-fg-strong max-w-[40ch] truncate"
        >
          {c.title}
        </span>
      </nav>

      {/* The case is named by its title, with who, how much and when on one quiet line */}
      <header>
        <h1 className="text-h1 text-fg-strong max-w-[36ch] font-sans font-semibold tracking-tight break-words">
          {c.title}
        </h1>
        <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-3 text-sm">
          {[
            [t('meta.expert'), c.expert.name],
            [t('meta.fee'), f.money(c.amount)],
            [t('meta.requested'), f.at(c.requestedAt)],
          ].map(([label, value]) => (
            <div key={label} className="grid gap-1">
              <dt className="text-fg-muted">{label}</dt>
              <dd className="text-fg-strong num font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
        {c.status !== 'CANCELLED_UNPAID' && (
          <div className="mt-6">
            <StatusRail
              size="lg"
              steps={RAIL.map((k) => t(`rail.${k}`))}
              current={RAIL_STEP[c.status] ?? 0}
              label={t(`status.${c.status}`)}
            />
          </div>
        )}
      </header>

      <div className="mt-7 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-6">
          {dto.extension && dto.status === 'IN_REVIEW' && (
            <ExtensionStatus
              extension={dto.extension}
              busy={busy}
              onDecide={(accept) =>
                perform(
                  () => reviewCaseActions.decideExtension(caseId, accept),
                  accept ? 'extensionAccepted' : 'extensionDeclined'
                )
              }
            />
          )}
          <CasePanel c={c} actions={actions} />
          {c.settlement && (
            <SettlementReceipt
              caseId={c.id}
              amount={c.amount}
              settlement={c.settlement}
              code={c.code ?? c.id}
              serviceName={c.serviceName}
              paidAt={dto.paidAt}
            />
          )}
          {c.result && (
            <ReviewResultView
              result={c.result}
              caseId={c.code ?? c.id}
              expert={c.expert}
            />
          )}
          {dto.sourceContent && dto.revisedContent && (
            <RevisedContentView
              source={dto.sourceContent}
              revised={dto.revisedContent}
            />
          )}
          <section className="paper border-border rounded-xl border p-6 shadow-none md:p-8">
            <h2 className="eyebrow font-sans">{t('live.request')}</h2>
            <p className="text-fg-strong mt-2 max-w-[65ch] break-words whitespace-pre-wrap">
              {c.problemDescription}
            </p>
            {c.expectedOutcome && (
              <>
                <h3 className="eyebrow mt-5 font-sans">{t('live.expected')}</h3>
                <p className="text-fg-strong mt-2 max-w-[65ch] break-words whitespace-pre-wrap">
                  {c.expectedOutcome}
                </p>
              </>
            )}
          </section>
          {CHAT_STATUSES.includes(c.status) && (
            <CaseChat caseId={caseId} role="CLIENT" />
          )}
          {/* Fraud or abuse goes to operations staff, not into the case; the expert is not told */}
          {!REPORT_HIDDEN.includes(c.status) && (
            <section className="paper flex flex-wrap items-center justify-between gap-3 p-6 md:p-8">
              <h2 className="eyebrow font-sans">{t('live.reportTitle')}</h2>
              <button
                type="button"
                disabled={busy}
                onClick={() => setDialog('reportExpert')}
                className="btn btn-press btn-secondary text-danger inline-flex items-center gap-2"
              >
                <Flag size={16} aria-hidden="true" />
                {t('live.reportExpert')}
              </button>
            </section>
          )}
        </div>
        <div className="[&_.paper]:border-border min-w-0 space-y-6 [&_.paper]:rounded-xl [&_.paper]:border [&_.paper]:shadow-none">
          <CaseAside c={c} />
          <CaseAttachments
            caseId={caseId}
            until={c.dispute?.openedAt}
            // The client adds files only when the expert asks for more information
            canUpload={c.status === 'AWAITING_USER_INFORMATION'}
            canRemove={
              UPLOAD_STATUSES.includes(c.status) && c.status !== 'DISPUTED'
            }
            requesterUserId={dto.requesterUserId}
            sourceFileName={
              dto.sourceContent ? null : (dto.sourceFileName ?? undefined)
            }
          />
        </div>
      </div>

      {c.status === 'AWAITING_ACCEPTANCE' && (
        <DecisionBar
          className="rounded-surface shadow-overlay mt-10"
          blockers={[]}
          secondary={
            <button
              type="button"
              disabled={busy}
              onClick={() => setDialog('report')}
              className="btn btn-press btn-secondary"
            >
              {t('panel.AWAITING_ACCEPTANCE.report')}
            </button>
          }
          primary={{
            label: t('panel.AWAITING_ACCEPTANCE.accept'),
            onClick: () => setDialog('accept'),
          }}
        />
      )}

      {dialog === 'pay' && c.status === 'AWAITING_PAYMENT' && (
        <TopupDialog
          onClose={() => setDialog(null)}
          casePayment={{
            create: () => createCasePayment(caseId),
            // The fee is already held in escrow; pay only moves the case to the expert
            onPaid: () => perform(() => reviewCaseActions.pay(caseId), 'paid'),
          }}
        />
      )}
      {dialog === 'accept' && (
        <AcceptDialog
          refund={c.clientTerms?.acceptRefund}
          onClose={() => setDialog(null)}
          onConfirm={() =>
            perform(() => reviewCaseActions.confirm(caseId), 'accepted')
          }
        />
      )}
      {dialog === 'earlyCancel' &&
        (c.status === 'PENDING_EXPERT_RESPONSE' ||
          c.status === 'AWAITING_PAYMENT') && (
          <EarlyCancelDialog
            stage={c.status}
            live
            onClose={() => setDialog(null)}
            onConfirm={() =>
              perform(
                () => reviewCaseActions.withdraw(caseId),
                c.status === 'AWAITING_PAYMENT' ? 'cancelledEarly' : 'withdrawn'
              )
            }
          />
        )}
      {dialog === 'report' && (
        <ReportDialog
          disputeRefund={c.clientTerms?.disputeRefund}
          onClose={() => setDialog(null)}
          onSubmit={(issue, description) =>
            perform(
              () => openCaseDispute(caseId, issue, description),
              'disputed'
            )
          }
        />
      )}
      {dialog === 'reportExpert' && (
        <ChallengeDialog
          kind="reportExpert"
          onClose={() => setDialog(null)}
          onSubmit={(reason) =>
            perform(() => reportCaseExpert(caseId, reason), 'expertReported')
          }
        />
      )}
      {toast && <Toast message={toast} onDone={() => setToast(null)} />}
    </>
  )
}
