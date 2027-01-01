import { errorToast, type ToastContent } from '@/components/ui/feedback/toast-content'
import { CaseDisclosure } from './CaseDisclosure'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, Navigate, useLocation } from 'react-router-dom'
import {
  ArrowLeft,
  ChevronDown,
  CircleAlert,
  Ellipsis,
  Flag,
  SearchX,
} from 'lucide-react'
import { Toast } from '@/components/ui/feedback/toast'
import { Modal } from '@/components/ui/feedback/modal'
import { StatusRail } from '@/components/ui/navigation/status-rail'
import { PageHeader } from '@/components/ui/layout/page-header'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { CASE_STATUS } from '@/lib/constants'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/features/auth'
import {
  createCasePayment,
  downloadDocumentVersion,
  openCaseDispute,
  reportCaseExpert,
  reviewCaseActions,
} from '../api/reviewCaseApi'
import { TopupDialog } from '@/features/credits/components/TopupDialog'
import { ApiError } from '@/lib/api-client'
import { useCaseError, useCaseRun, useLiveCase } from '../hooks/useReviewCases'
import { ExtensionStatus } from './CaseExtension'
import { claimable } from '../mapper'
import type { CaseStatus } from '../types'
import {
  CLOSED_STATUSES,
  fundsOf,
  RAIL,
  RAIL_STEP,
  useCaseFormat,
} from '../ui'
import { CaseAside } from './CaseAside'
import { CaseAttachments, save } from './CaseAttachments'
import { CaseEvidence } from './CaseEvidence'
import { CompensationClaim } from './CompensationClaim'
import { RevisedContentView } from './RevisedContentView'
import { fieldText } from './fieldText'
import { TemplateLayout } from '@/features/drafting/components/TemplateLayout'
import { FloatingCaseChat } from './CaseChat'
import {
  AcceptDialog,
  ChallengeDialog,
  EarlyCancelDialog,
  ReportDialog,
  RequestFixDialog,
} from './CaseDialogs'
import { CasePanel, type PanelActions } from './CasePanel'
import { ReviewResultView } from './ReviewResultView'
import { SettlementReceipt } from './SettlementReceipt'

// Closed without finishing: the rail marks where the case stopped
const STOPPED: CaseStatus[] = CLOSED_STATUSES.filter(
  (s) => s !== 'COMPLETED' && s !== 'RESOLVED'
)
const CHAT_STATUSES: CaseStatus[] = [
  'IN_REVIEW',
  'AWAITING_USER_INFORMATION',
  'AWAITING_ACCEPTANCE',
  'AWAITING_FIX',
]
// The client sends no new documents while the expert fixes the result
const REMOVE_STATUSES: CaseStatus[] = CHAT_STATUSES.filter(
  (s) => s !== 'AWAITING_FIX'
)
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
    expertName,
    expertAvatar,
    expertPending,
    disputePending,
    disputeError: disputeLoadError,
    refetchDispute,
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
    | 'accept'
    | 'earlyCancel'
    | 'report'
    | 'requestFix'
    | 'reportExpert'
    | 'pay'
    | 'withdrawDispute'
    | 'stopFieldRevoked'
    | null
  >(openPay ? 'pay' : null)
  const [toast, setToast] = useState<ToastContent | null>(null)
  const [focusedField, setFocusedField] = useState<string | undefined>()
  const changedIds = new Set(
    dto?.sourceContent && dto?.revisedContent
      ? Object.keys({ ...dto.sourceContent, ...dto.revisedContent }).filter(
          (k) =>
            fieldText(dto.sourceContent?.[k]) !==
            fieldText(dto.revisedContent?.[k])
        )
      : []
  )
  const [reportError, setReportError] = useState<string | null>(null)
  const [acceptError, setAcceptError] = useState<string | null>(null)
  const [disputeError, setDisputeError] = useState<string | null>(null)
  const [fixError, setFixError] = useState<string | null>(null)
  const [withdrawError, setWithdrawError] = useState<string | null>(null)
  const expire = useCallback(() => {
    void refetch()
    if (dto?.status === 'DISPUTED' || dto?.status === 'RESOLVED')
      void refetchDispute()
  }, [refetch, refetchDispute, dto?.status])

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
      | 'stoppedFieldRevoked'
  ) =>
    run(action, {
      onSuccess: () => {
        setDialog(null)
        setToast(t(`toast.${toastKey}`))
      },
      onError: (e) => {
        setDialog(null)
        setToast(errorToast(toMessage(e)))
      },
    })

  const openReport = () => {
    setDisputeError(null)
    setDialog('report')
  }
  const actions: PanelActions = {
    requestFix: c.fixAvailable
      ? () => {
          setFixError(null)
          setDialog('requestFix')
        }
      : undefined,
    report: c.fixRequest ? openReport : undefined,
    accept: () => {
      setAcceptError(null)
      setDialog('accept')
    },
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
    withdrawDispute: () => {
      setWithdrawError(null)
      setDialog('withdrawDispute')
    },
  }

  const collapsedDelivery = ['DISPUTED', 'RESOLVED', 'COMPLETED'].includes(c.status)
  const DeliveryContainer = collapsedDelivery ? 'details' : 'section'
  const SettlementContainer = c.status === 'COMPLETED' ? CaseDisclosure : 'div'

  return (
    <div className="[&_.paper]:border-border-subtle min-w-0 [&_.paper]:border [&_.paper]:shadow-none [&_h2]:font-sans [&_h3]:font-sans">
      <nav
        aria-label={t('nav.cases')}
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
        <PageHeader
          actions={
            !REPORT_HIDDEN.includes(c.status) ? (
              <CaseReportMenu
                onReportIssue={
                  c.status === 'AWAITING_ACCEPTANCE' ? openReport : undefined
                }
                serious={c.fixAvailable}
                busy={busy}
                onReport={() => {
                  setReportError(null)
                  setDialog('reportExpert')
                }}
              />
            ) : undefined
          }
          title={c.title}
          className="[&_h1]:max-w-[42ch] [&_h1]:font-sans [&_h1]:text-[30px]! [&_h1]:leading-snug [&_h1]:break-words max-sm:[&_h1]:text-2xl!"
          badge={
            <StatusBadge
              status={{
                label: t(`status.${c.status}`),
                tone: CASE_STATUS[c.status].tone,
              }}
              showIndicator={false}
              className="rounded-md border border-current/20 px-3 py-1.5 text-sm font-semibold"
            />
          }
        />
        <dl className="border-border-subtle mt-4 flex flex-wrap gap-x-8 gap-y-3 border-b pb-4 text-sm">
          {[
            [
              t('meta.expert'),
              expertName ||
                (expertPending
                  ? t('common:loading')
                  : t('meta.expertUnavailable')),
            ],
            [t('meta.fee'), f.money(c.amount)],
            [t('meta.requested'), f.at(c.requestedAt)],
          ].map(([label, value]) => (
            <div key={label} className="grid gap-1">
              <dt className="text-fg-muted">{label}</dt>
              <dd className="text-fg-strong num flex flex-wrap items-center gap-2 font-semibold">
                {value}
                {label === t('meta.fee') &&
                  !(
                    fundsOf(c) === 'none' && CLOSED_STATUSES.includes(c.status)
                  ) && (
                    <StatusBadge
                      showIndicator={false}
                      status={{
                        label: t(
                          fundsOf(c) === 'held'
                            ? 'funds.heldByPlatform'
                            : fundsOf(c) === 'locked'
                              ? 'funds.lockedByPlatform'
                              : `funds.${fundsOf(c)}`
                        ),
                        tone: (
                          {
                            none: 'neutral',
                            held: 'info',
                            locked: 'warning',
                            settled: 'success',
                          } as const
                        )[fundsOf(c)],
                      }}
                      className="rounded text-xs font-medium"
                    />
                  )}
                {label === t('meta.fee') &&
                  ['held', 'locked'].includes(fundsOf(c)) && (
                    <HelpTip
                      label={t(
                        fundsOf(c) === 'held'
                          ? 'funds.heldByPlatform'
                          : 'funds.lockedByPlatform'
                      )}
                    >
                      {t(
                        fundsOf(c) === 'held'
                          ? 'funds.heldHelp'
                          : 'funds.lockedHelp'
                      )}
                    </HelpTip>
                  )}
              </dd>
            </div>
          ))}
        </dl>
        {c.status !== 'CANCELLED_UNPAID' && (
          <div className="mt-7 pb-2 [&_.rail-dot]:!size-5 [&_.rail-dot-current]:!-mt-1 [&_.rail-dot-current]:!size-7 [&_.rail-track]:!top-0.5 [&_li>span:last-child]:!text-sm sm:[&_li>span:last-child]:!text-base">
            <StatusRail
              size="lg"
              steps={RAIL.map((k) =>
                t(
                  ['DISPUTED', 'RESOLVED'].includes(c.status) &&
                    k === 'acceptance'
                    ? 'rail.dispute'
                    : `rail.${k}`
                )
              )}
              current={RAIL_STEP[c.status] ?? 0}
              stopped={STOPPED.includes(c.status)}
              label={t(`status.${c.status}`)}
              pulseCurrent={[
                'AWAITING_PAYMENT',
                'PENDING_EXPERT_RESPONSE',
                'IN_REVIEW',
                'AWAITING_USER_INFORMATION',
                'AWAITING_ACCEPTANCE',
                'AWAITING_FIX',
                'DISPUTED',
              ].includes(c.status)}
            />
          </div>
        )}
      </header>

      <div className="mt-6 grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div id="case-current-work" className="min-w-0 scroll-mt-24 space-y-5">
          {c.status === 'AWAITING_ACCEPTANCE' && (
            <CasePanel c={c} actions={actions} />
          )}
          {dto.expertFieldRevoked && (
            <section role="status" className="paper bg-warning-soft p-5 md:p-6">
              <h2 className="text-fg-strong text-base font-semibold">
                {t('fieldRevoked.title')}
              </h2>
              <p className="mt-2 text-sm leading-relaxed">
                {t('fieldRevoked.body')}
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => setDialog('stopFieldRevoked')}
                className="btn btn-press btn-danger mt-4 disabled:opacity-60"
              >
                {t('fieldRevoked.stop')}
              </button>
            </section>
          )}
          {dto.extension && ['IN_REVIEW', 'AWAITING_USER_INFORMATION'].includes(dto.status) && (
            <ExtensionStatus
              deliveryDeadline={dto.deliveryDeadline}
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
          {c.status !== 'AWAITING_ACCEPTANCE' &&
            (['DISPUTED', 'RESOLVED'].includes(c.status) && !c.dispute ? (
              <section
                // While loading, hold about the decision card's height so the page below does not jump
                className={cn(
                  'paper p-5 md:p-6',
                  disputePending &&
                    !disputeLoadError &&
                    'min-h-[35rem] md:min-h-[30rem] lg:min-h-96'
                )}
              >
                {disputePending && !disputeLoadError ? (
                  <p role="status" className="text-fg">
                    {t(
                      c.status === 'RESOLVED'
                        ? 'panel.RESOLVED.loadingDecision'
                        : 'panel.DISPUTED.loading'
                    )}
                  </p>
                ) : (
                  <div role="alert" className="space-y-3">
                    <p className="text-danger">
                      {t(
                        c.status === 'RESOLVED'
                          ? 'panel.RESOLVED.loadFailed'
                          : 'panel.DISPUTED.loadFailed'
                      )}
                    </p>
                    <button
                      type="button"
                      onClick={() => void refetchDispute()}
                      className="btn btn-secondary"
                    >
                      {t('retry')}
                    </button>
                  </div>
                )}
              </section>
            ) : (
              <CasePanel c={c} actions={actions} resolvedSettlement={
                c.status === 'RESOLVED' && c.dispute?.decision && c.settlement ? (
                  <SettlementReceipt
                    bare
                    caseId={c.id}
                    amount={c.amount}
                    settlement={c.settlement}
                    code={c.code ?? ''}
                    serviceName={c.serviceName}
                    paidAt={dto.paidAt}
                  />
                ) : undefined
              } />
            ))}
          {c.settlement && c.status !== 'RESOLVED' && (
            <SettlementContainer title={c.status === 'COMPLETED' ? t('settlement.resolvedTitle') : undefined}>
            <SettlementReceipt
              bare={c.status === 'COMPLETED'}
              caseId={c.id}
              amount={c.amount}
              settlement={c.settlement}
              code={c.code ?? ''}
              serviceName={c.serviceName}
              paidAt={dto.paidAt}
            />
            </SettlementContainer>
          )}
          {c.result && (
            <DeliveryContainer
              aria-labelledby="case-delivery-title"
              className={collapsedDelivery ? "paper group space-y-4 p-5 md:p-6" : "space-y-4"}
            >
              {collapsedDelivery ? (
                <summary id="case-delivery-title" className="text-fg-strong focus:outline-none focus-visible:outline-accent flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-base font-semibold focus-visible:outline-2 [&::-webkit-details-marker]:hidden">
                  {t(c.status === 'DISPUTED' ? 'live.delivery.disputedTitle' : 'live.delivery.archivedTitle')}
                  <ChevronDown size={18} aria-hidden="true" className="text-fg-muted transition-transform group-open:rotate-180" />
                </summary>
              ) : (
                <h2
                  id="case-delivery-title"
                  className="text-fg-strong font-sans text-xl font-semibold"
                >
                  {t('live.delivery.title')}
                </h2>
              )}
              <ReviewResultView
                result={c.result}
                caseId={c.code ?? ''}
                expert={c.expert}
              />
              {dto.sourceContent &&
                dto.revisedContent &&
                !(dto.sourceFields && dto.sourceTemplateVersionId) && (
                  <RevisedContentView
                    source={dto.sourceContent}
                    revised={dto.revisedContent}
                    schema={dto.sourceFields}
                  />
                )}
              <CaseAttachments
                caseId={caseId}
                presentation="review"
                party="expert"
                title={t('live.delivery.files')}
                sourceFileName={null}
                requesterUserId={dto.requesterUserId}
                until={c.dispute?.openedAt}
              />
            </DeliveryContainer>
          )}
          {['DISPUTED', 'RESOLVED'].includes(c.status) && (
            <CaseEvidence caseId={caseId} />
          )}
          {/* Once the case ended, damage the tax authority finds is claimed here, apart from a dispute */}
          {claimable(dto) && (
            <CompensationClaim
              caseId={caseId}
              role="client"
              withEvidence={c.status !== 'RESOLVED'}
            />
          )}
          {!c.result &&
            dto.sourceContent &&
            dto.revisedContent &&
            !(dto.sourceFields && dto.sourceTemplateVersionId) && (
              <RevisedContentView
                source={dto.sourceContent}
                revised={dto.revisedContent}
                schema={dto.sourceFields}
              />
            )}
          {CHAT_STATUSES.includes(c.status) && (
            <FloatingCaseChat
              key={caseId}
              caseId={caseId}
              role="CLIENT"
              peerName={expertName}
              peerAvatar={expertAvatar}
            />
          )}
        </div>
        <div className="[&_.paper]:border-border min-w-0 space-y-5 [&_.paper]:border [&_.paper]:p-5 [&_.paper]:shadow-none">
          <div id="case-files" className="scroll-mt-24">
            <CaseAttachments
              party={c.result ? 'client' : undefined}
              title={c.result ? t('live.delivery.originalFiles') : undefined}
              presentation="review"
              caseId={caseId}
              until={c.dispute?.openedAt}
              canRemove={REMOVE_STATUSES.includes(c.status)}
              requesterUserId={dto.requesterUserId}
              // A draft written in the app comes back filled into its Word template
              sourceFileName={
                dto.sourceFileName ??
                (dto.sourceContent
                  ? `${t('live.files.sourceName')}.docx`
                  : undefined)
              }
            />
          </div>
          <CaseDisclosure id="case-original-request" title={t('live.originalRequest')}>
            <div className="border-border-subtle mt-4 border-t pt-4">
              <h3 className="text-fg-muted text-xs font-semibold">
                {t('live.reviewScope')}
              </h3>
              {(c.problemDescription ?? '')
                .split('\n')
                .filter((line) => line.trim())
                .map((line, index) => (
                  <p
                    key={index}
                    className={
                      index === 0
                        ? 'text-fg-strong mt-2 text-sm leading-relaxed font-semibold break-words'
                        : 'text-fg mt-2 text-sm leading-relaxed break-words'
                    }
                  >
                    {line}
                  </p>
                ))}
            </div>
            {c.expectedOutcome && (
              <div className="bg-info-soft mt-4 rounded-lg p-3.5">
                <h3 className="text-info font-sans text-xs font-semibold">
                  {t('live.expected')}
                </h3>
                <p className="text-fg-strong mt-2 text-sm leading-relaxed font-medium break-words whitespace-pre-wrap">
                  {c.expectedOutcome}
                </p>
              </div>
            )}
          </CaseDisclosure>
          <CaseAside c={c} compact />
        </div>
      </div>

      {/* Template layout and compact change summary aligned with the main/sidebar columns */}
      {dto.sourceFields && dto.sourceTemplateVersionId && dto.sourceContent && (
        <div className="mt-6 grid gap-5 xl:grid-cols-[minmax(0,1fr)_20rem] xl:items-start">
          <div className="min-w-0">
            <TemplateLayout
              template={{
                id: dto.sourceTemplateVersionId,
                templateId: '',
                version: 0,
                title: '',
                description: '',
                category: '',
                status: 'ACTIVE',
                updatedAt: '',
                fields: dto.sourceFields,
                hasFile: true,
              }}
              input={Object.fromEntries(
                Object.entries({
                  ...dto.sourceContent,
                  ...dto.revisedContent,
                }).map(([k, v]) => [k, fieldText(v)])
              )}
              scroll={false}
              disabled
              focusId={focusedField}
              changedIds={changedIds}
              // The expert's revision downloads once the client accepted; until then it is read here only
              onDownload={
                !dto.revisedContent
                  ? undefined
                  : dto.resultVersionId
                    ? () =>
                        downloadDocumentVersion(dto.documentId, dto.resultVersionId!)
                          .then((blob) =>
                            save(
                              blob,
                              `${(dto.sourceFileName ?? c.title).replace(/\.[^.]+$/, '')} (${t('live.delivery.revisedSuffix')}).docx`
                            )
                          )
                          .catch((e: unknown) => setToast(errorToast(toMessage(e))))
                    : null
              }
            />
          </div>
          {dto.revisedContent && (
            <div className="[&_.paper]:border-border min-w-0 xl:sticky xl:top-24 [&_.paper]:border [&_.paper]:p-5 [&_.paper]:shadow-none">
              <RevisedContentView
                source={dto.sourceContent}
                revised={dto.revisedContent}
                schema={dto.sourceFields}
                compact
                selectedKey={focusedField}
                onSelectField={setFocusedField}
              />
            </div>
          )}
        </div>
      )}

      {dialog === 'pay' && c.status === 'AWAITING_PAYMENT' && (
        <TopupDialog
          onClose={() => setDialog(null)}
          casePayment={{
            caseId,
            // Show the case's own wording; the code stays so a paid-meanwhile link still counts
            create: () =>
              createCasePayment(caseId).catch((e: unknown) => {
                throw e instanceof ApiError
                  ? new ApiError(toMessage(e), e.status, e.code)
                  : e
              }),
            // The fee is already held in escrow; pay only moves the case to the expert
            onPaid: () => perform(() => reviewCaseActions.pay(caseId), 'paid'),
          }}
        />
      )}
      {dialog === 'stopFieldRevoked' && dto.expertFieldRevoked && (
        <Modal
          title={t('fieldRevoked.confirmTitle')}
          description={t('fieldRevoked.confirmBody')}
          preventClose={busy}
          onClose={() => setDialog(null)}
          footer={
            <>
              <button
                type="button"
                autoFocus
                disabled={busy}
                onClick={() => setDialog(null)}
                className="btn btn-press btn-secondary"
              >
                {t('fieldRevoked.keep')}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  perform(
                    () => reviewCaseActions.stopForRevokedField(caseId),
                    'stoppedFieldRevoked'
                  )
                }
                className="btn btn-press btn-danger disabled:opacity-60"
              >
                {t('fieldRevoked.stop')}
              </button>
            </>
          }
        />
      )}
      {dialog === 'withdrawDispute' && c.status === 'DISPUTED' && (
        <AcceptDialog
          withdrawDispute
          fixIgnored={c.dispute?.issue === 'FIX_NOT_DELIVERED'}
          busy={busy}
          error={withdrawError}
          refund={c.clientTerms?.acceptRefund}
          onClose={() => setDialog(null)}
          onConfirm={() => {
            setWithdrawError(null)
            run(() => reviewCaseActions.withdrawDispute(caseId), {
              onSuccess: () => {
                setDialog(null)
                setToast(t('toast.disputeWithdrawn'))
              },
              onError: (error) => setWithdrawError(toMessage(error)),
            })
          }}
        />
      )}
      {dialog === 'accept' && (
        <AcceptDialog
          busy={busy}
          error={acceptError}
          refund={c.clientTerms?.acceptRefund}
          onClose={() => setDialog(null)}
          onConfirm={() => {
            setAcceptError(null)
            run(() => reviewCaseActions.confirm(caseId), {
              onSuccess: () => {
                setDialog(null)
                setToast(t('toast.accepted'))
              },
              onError: (error) => setAcceptError(toMessage(error)),
            })
          }}
        />
      )}
      {dialog === 'earlyCancel' &&
        (c.status === 'PENDING_EXPERT_RESPONSE' ||
          c.status === 'AWAITING_PAYMENT') && (
          <EarlyCancelDialog
            stage={c.status}
            amount={c.amount}
            busy={busy}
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
      {dialog === 'requestFix' && (
        <RequestFixDialog
          busy={busy}
          error={fixError}
          onClose={() => setDialog(null)}
          onSubmit={(errors) => {
            setFixError(null)
            run(() => reviewCaseActions.requestFix(caseId, errors), {
              onSuccess: () => {
                setDialog(null)
                setToast(t('fix.requested'))
              },
              onError: (error) => setFixError(toMessage(error)),
            })
          }}
        />
      )}
      {dialog === 'report' && (
        <ReportDialog
          seriousOnly={c.fixAvailable}
          busy={busy}
          error={disputeError}
          disputeRefund={c.clientTerms?.disputeRefund}
          onClose={() => setDialog(null)}
          onSubmit={(issue, description) => {
            setDisputeError(null)
            run(() => openCaseDispute(caseId, issue, description), {
              onSuccess: () => {
                setDialog(null)
                setToast(t('toast.disputed'))
              },
              onError: (error) => setDisputeError(toMessage(error)),
            })
          }}
        />
      )}
      {dialog === 'reportExpert' && (
        <ChallengeDialog
          kind="reportExpert"
          busy={busy}
          error={reportError}
          onClose={() => setDialog(null)}
          onSubmit={(reason) => {
            setReportError(null)
            run(() => reportCaseExpert(caseId, reason), {
              onSuccess: () => {
                setDialog(null)
                setToast(t('toast.expertReported'))
              },
              onError: (error) => setReportError(toMessage(error)),
            })
          }}
        />
      )}
      {toast && <Toast message={toast} onDone={() => setToast(null)} />}
    </div>
  )
}

/** A secondary action stays out of the case's primary response flow. */
function CaseReportMenu({
  busy,
  onReport,
  onReportIssue,
  serious = false,
}: {
  busy: boolean
  onReport: () => void
  onReportIssue?: () => void
  /** The fix round is still open, so only a serious breach goes straight to an admin */
  serious?: boolean
}) {
  const { t } = useTranslation('reviewCase')
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const action = useRef<HTMLButtonElement>(null)
  const id = useId()
  useEffect(() => {
    if (!open) return
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target))
        setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [open])
  return (
    <div
      ref={root}
      className="relative"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node))
          setOpen(false)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          setOpen(false)
          trigger.current?.focus()
        }
      }}
    >
      <button
        ref={trigger}
        type="button"
        aria-label={t('live.moreActions')}
        title={t('live.moreActions')}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault()
            setOpen(true)
            requestAnimationFrame(() => action.current?.focus())
          }
        }}
        className="border-border bg-paper text-fg hover:bg-sunken hover:text-fg-strong focus-visible:outline-accent grid size-11 place-items-center rounded-lg border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        <Ellipsis size={20} aria-hidden="true" />
      </button>
      {open && (
        <div
          id={id}
          className="border-border-subtle bg-paper absolute top-full right-0 z-20 mt-2 w-60 max-w-[calc(100vw-2rem)] rounded-lg border p-1.5 shadow-lg"
        >
          {onReportIssue && (
            <button
              ref={action}
              type="button"
              disabled={busy}
              onClick={() => {
                setOpen(false)
                trigger.current?.focus()
                onReportIssue()
              }}
              className="text-fg-strong hover:bg-sunken focus-visible:outline-accent flex min-h-11 w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm font-medium focus-visible:outline-2 disabled:opacity-60"
            >
              <CircleAlert size={16} aria-hidden="true" />
              {t(serious ? 'fix.reportSerious' : 'live.reportDelivery')}
            </button>
          )}
          <button
            ref={onReportIssue ? undefined : action}
            type="button"
            disabled={busy}
            onClick={() => {
              setOpen(false)
              onReport()
            }}
            className="text-danger hover:bg-danger-soft focus-visible:outline-accent flex min-h-11 w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm font-medium focus-visible:outline-2 disabled:opacity-60"
          >
            <Flag size={16} aria-hidden="true" />
            {t('live.reportExpert')}
          </button>
        </div>
      )}
    </div>
  )
}
