import { DisclosureCard } from '@/components/ui/layout/disclosure-card'
import { useQuery } from '@tanstack/react-query'
import { getUsers } from '@/features/user-management/api/usersApi'
import { usersKeys } from '@/features/user-management/api/queryKeys'
import { getExperts } from '@/features/expert-vetting/api/adminApi'
import { adminKeys } from '@/features/expert-vetting/api/queryKeys'
import { hasAnyPermission, Permission, useAuthStore } from '@/features/auth'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  ArrowLeft,
  RefreshCw,
  History,
  Files,
  UserRound,
  BriefcaseBusiness,
  CalendarDays,
  Clock3,
  MessageSquareText,
  ClipboardList,
  type LucideIcon,
} from 'lucide-react'
import { PageHeader } from '@/components/ui/layout/page-header'
import { formatDateTime } from '@/lib/utils'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { Toast } from '@/components/ui/feedback/toast'
import { AdminLayout } from '@/app/layouts/admin/AdminLayout'
import { DisputeDecision } from '../../features/disputes-escrow/components/DisputeDecision'
import { HistoryTab } from '../../features/expert-vetting/components/HistoryTab'
import {
  disputeBadgeKey,
  disputeHoursLeft,
  disputeSlaHours,
} from '../../features/disputes-escrow/utils/disputes'
import { useAdminNav } from '@/app/layouts/admin/useAdminNav'
import { useDispute } from '../../features/disputes-escrow/hooks/useDispute'
import { OperationsUnavailable } from '@/features/disputes-escrow/components/OperationsUnavailable'
import { LoadError } from '@/components/ui/feedback/load-error'
import { DisputeFilesPanel } from '@/features/disputes-escrow/components/DisputeFilesPanel'
import { CaseEvidence } from '@/features/review-case/components/CaseEvidence'

function StatementSection({
  title,
  icon: Icon,
  rows,
}: {
  title: string
  icon: LucideIcon
  rows: [string, string | null | undefined][]
}) {
  return (
    <section className="border-border-subtle space-y-5 first:pt-3 not-last:pb-2 not-first:border-t not-first:pt-6">
      <h3 className="text-fg-strong flex items-center gap-2 text-[1rem] font-bold">
        <Icon size={17} className="text-accent-text shrink-0" aria-hidden />
        {title}
      </h3>
      <dl className="divide-border-subtle divide-y">
        {rows.map(([label, value]) => (
          <div key={label} className="py-5 first:pt-0 last:pb-0">
            <dt className="text-fg-strong text-[1rem] font-semibold">{label}</dt>
            <dd className="text-fg-strong mt-2 text-base leading-7 [overflow-wrap:anywhere] whitespace-pre-wrap">
              {value || '—'}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

export default function AdminDisputeDetailPage() {
  const id = useParams().id!
  const nav = useAdminNav()
  const user = useAuthStore((state) => state.user)
  const directory = useQuery({
    queryKey: usersKeys.all,
    queryFn: ({ signal }) => getUsers(signal),
    enabled: hasAnyPermission(user, [Permission.UserManage]),
  })
  // The expert's email lives on the managed expert list, which only expert approvers can read
  const experts = useQuery({
    queryKey: adminKeys.experts(),
    queryFn: ({ signal }) => getExperts(signal),
    enabled: hasAnyPermission(user, [Permission.ExpertApprove]),
  })
  const { dispute, isLoading, error, isFetching, refetch, decide, escalate } =
    useDispute(id, !nav.disputesUnavailable)
  const { t } = useTranslation(['admin', 'common'])
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])
  const [toast, setToast] = useState<string | null>(null)
  const navigate = useNavigate()
  const clearToast = useCallback(() => setToast(null), [])

  const showDecision =
    !!dispute &&
    !!(dispute.assignedToMe || dispute.resolvedAt || !dispute.decideBy)
  const statements = useRef<HTMLDivElement>(null)
  const decision = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const left = statements.current
    const right = decision.current
    const grid = right?.closest<HTMLElement>('[data-dispute-grid]')
    if (!left || !right || !grid) return

    // Measure natural content only, so both cards can shrink again after a change.
    const syncHeight = () => {
      const height = Math.max(left.offsetHeight, right.offsetHeight)
      grid.style.setProperty('--dispute-height', height + 'px')
    }
    const observer = new ResizeObserver(syncHeight)
    observer.observe(left)
    observer.observe(right)
    syncHeight()
    return () => {
      observer.disconnect()
      grid.style.removeProperty('--dispute-height')
    }
  }, [showDecision, nav.disputesUnavailable])

  const listLink = (
    <Link to="/admin/disputes" className="hover:text-fg-strong">
      {t('disputes.title')}
    </Link>
  )
  const layout = { ...nav, section: 'disputes' as const }

  // Deep links from bookmarks or the bell land here too: same honest state as the list
  if (nav.disputesUnavailable) {
    return (
      <AdminLayout {...layout} breadcrumb={listLink}>
        <h1 className="text-h1">{t('disputes.title')}</h1>
        <OperationsUnavailable area="disputes" />
      </AdminLayout>
    )
  }

  if (!dispute) {
    return (
      <AdminLayout {...layout} breadcrumb={listLink}>
        <h1 className="text-h1" aria-live="polite">
          {isLoading
            ? t('common:loading')
            : error
              ? t('disputes.title')
              : t('disputes.notFound', { id: '—' })}
        </h1>
        {error && <LoadError error={error} className="paper mt-6 px-4 py-8" />}
        <Link to="/admin/disputes" className="action-solid mt-3">
          {t('disputes.back')}
        </Link>
      </AdminLayout>
    )
  }

  const { evidence, complaint } = dispute
  const hoursLeft = disputeHoursLeft(dispute, now)
  const code = dispute.code ?? (dispute.id.startsWith('HS-') ? dispute.id : '—')
  const customer = directory.data?.find(
    (person) =>
      person.id === dispute.clientUserId || person.email === dispute.client
  )
  // Seeded or older profiles carry no email of their own: fall back to the account's
  const managedExpert = experts.data?.find(
    (e) => e.expertId === dispute.expertProfileId
  )
  const expertEmail =
    managedExpert?.email ||
    directory.data?.find((person) => person.id === managedExpert?.expertUserId)
      ?.email
  const customerName =
    customer?.name ??
    (dispute.client?.includes('@') ? '—' : (dispute.client ?? '—'))

  return (
    <AdminLayout
      {...layout}
      breadcrumb={
        <>
          {listLink} <span aria-hidden="true">/</span>{' '}
          <span className="text-fg-strong num" aria-current="page">
            {code}
          </span>
        </>
      }
    >
      <div className="w-full min-w-0 @container">
        <Link
          to="/admin/disputes"
          className="action-compact text-fg-muted mb-3 -ml-2 inline-flex items-center gap-2 text-sm font-medium"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          {t('disputes.back')}
        </Link>
        <PageHeader
          title={
            <>
              {t('disputes.title')}{' '}
              <span className="inline-block whitespace-nowrap">· {code}</span>
            </>
          }
          badge={
            <StatusBadge
              status={
                dispute.resolvedAt
                  ? { label: t('disputes.resolved'), tone: 'success' }
                  : {
                      label: t(disputeBadgeKey(dispute)),
                      tone: dispute.escalatedAt ? 'info' : 'warning',
                    }
              }
            />
          }
          actions={
            <button
              type="button"
              disabled={isFetching}
              aria-busy={isFetching}
              onClick={() => void refetch()}
              className="btn btn-press btn-primary min-w-32"
            >
              <RefreshCw
                size={16}
                className={isFetching ? 'animate-spin' : ''}
                aria-hidden="true"
              />
              {t('disputes.ui.refresh')}
            </button>
          }
        />
        {error && (
          <p role="alert" className="text-warning mt-4 text-sm">
            {t('disputes.ui.refreshFailed')}
          </p>
        )}
        <dl
          aria-label={t('disputes.ui.information')}
          className="paper bg-border-subtle! mt-6 grid gap-px overflow-hidden text-sm shadow-none sm:grid-cols-2 @[60rem]:grid-cols-[1.2fr_1.2fr_1fr_1fr]"
        >
          {(
            [
              [
                UserRound,
                t('disputes.meta.client'),
                customerName,
                customer?.email ?? dispute.client,
              ],
              [
                BriefcaseBusiness,
                t('disputes.meta.expert'),
                dispute.expert ?? '—',
                expertEmail,
              ],
              [
                CalendarDays,
                t('disputes.ui.opened'),
                formatDateTime(dispute.openedAt),
              ],
              [
                Clock3,
                t('disputes.ui.deadline'),
                dispute.decideBy ? formatDateTime(dispute.decideBy) : '—',
              ],
            ] as const
          ).map(([Icon, label, value, email]) => (
            <div key={label} className="bg-paper min-w-0 px-5 py-4">
              <dt className="text-fg-muted flex items-center gap-2">
                <Icon size={16} className="text-accent-text" aria-hidden />
                {label}
              </dt>
              <dd className="text-fg-strong mt-2 font-semibold [overflow-wrap:anywhere] tabular-nums">
                {value}
                {email && email !== value && (
                  <span className="text-fg-muted mt-1 block text-xs font-normal">
                    {email}
                  </span>
                )}
              </dd>
            </div>
          ))}
        </dl>

        <div
          data-dispute-grid
          className={`mt-5 grid items-start gap-5 ${showDecision ? '@[60rem]:grid-cols-[minmax(0,1fr)_clamp(23rem,30%,30rem)]' : ''}`}
        >
          <div className="min-w-0 space-y-5">
            <div className="paper shadow-none has-[details:not([open])]:min-h-0! @[60rem]:min-h-[calc(var(--dispute-height,0px)+2px)]">
              <div ref={statements}>
                <DisclosureCard title={t('disputes.statements')} icon={MessageSquareText} expanded embedded>
                  <StatementSection
                    title={t('disputes.complaint.title')}
                    icon={MessageSquareText}
                    rows={[
                      [t('disputes.complaint.issue'), complaint.issue],
                      [
                        t('disputes.complaint.description'),
                        complaint.description,
                      ],
                      ...(complaint.attachment
                        ? [
                            [
                              t('disputes.complaint.attachment'),
                              complaint.attachment,
                            ] as [string, string],
                          ]
                        : []),
                    ]}
                  />
                  {dispute.decideBy && (
                    <StatementSection
                      title={t('disputes.expertSide.title')}
                      icon={ClipboardList}
                      rows={[
                        [
                          t('disputes.expertSide.statement'),
                          dispute.expertStatement ??
                            (dispute.statementDueBy &&
                            new Date(dispute.statementDueBy).getTime() <= now
                              ? t('disputes.expertSide.statementMissed')
                              : t('disputes.expertSide.noStatement')),
                        ],
                        [
                          t('disputes.expertSide.summary'),
                          dispute.reviewSummary ??
                            t('disputes.expertSide.noSummary'),
                        ],
                      ]}
                    />
                  )}
                </DisclosureCard>
              </div>
            </div>

            {evidence && (
              <DisclosureCard title={t('disputes.evidence')} icon={Files} expanded>
                <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                  <div className="bg-sunken rounded-surface p-3">
                    <p className="text-fg-muted text-caption">
                      {evidence.draft.label}
                    </p>
                    <p className="mt-1">
                      {evidence.draft.text}
                      <del className="text-fg-muted">
                        {evidence.draft.change}
                      </del>
                    </p>
                  </div>
                  <div className="bg-sunken rounded-surface p-3">
                    <p className="text-fg-muted text-caption">
                      {evidence.revision.label.replace(
                        'Expert Revision',
                        t('disputes.ui.revision')
                      )}
                    </p>
                    <p className="mt-1">
                      {evidence.revision.text}
                      <ins className="text-revised">
                        {evidence.revision.change}
                      </ins>
                    </p>
                  </div>
                </div>
                <p className="text-fg-muted mt-3 text-sm">{evidence.note}</p>
              </DisclosureCard>
            )}

            {/* A real case: the locked versions side by side, the errors listed and who did what */}
            {dispute.decideBy && (
              <CaseEvidence caseId={dispute.id} scope="admin" />
            )}
            {dispute.decideBy && !dispute.resolvedAt && (
              <DisputeFilesPanel
                caseId={dispute.id}
                userId={user?.id}
                onAssignmentChange={() => void refetch()}
              />
            )}

            {dispute.history.length > 0 && (
              <DisclosureCard title={t('disputes.auditLog')} icon={History}>
                  <HistoryTab variant="panel" history={dispute.history} />
              </DisclosureCard>
            )}
          </div>

          {showDecision && (
            <div className="paper min-w-0 shadow-none @[60rem]:min-h-[calc(var(--dispute-height,0px)+2px)]">
              <div ref={decision}>
                <DisputeDecision
                  hoursLeft={hoursLeft}
                  slaHours={disputeSlaHours(dispute)}
                  decided={!!dispute.resolvedAt}
                  escalated={!!dispute.escalatedAt}
                  awaitingStatementUntil={
                    !dispute.expertStatement &&
                    dispute.statementDueBy &&
                    new Date(dispute.statementDueBy).getTime() > now
                      ? dispute.statementDueBy
                      : undefined
                  }
                  fee={dispute.fee}
                  platformFeePct={dispute.platformFeePct}
                  ifUpheld={dispute.ifUpheld}
                  ifRejected={dispute.ifRejected}
                  onEscalate={(reason) =>
                    escalate(reason).then(() =>
                      setToast(t('disputes.escalation.toast'))
                    )
                  }
                  onDecide={(outcome, reason) =>
                    // A decided dispute leaves the open queue this page reads, so go back to the list and say so there
                    decide({ outcome, reason }).then(() =>
                      navigate('/admin/disputes', {
                        state: { toast: t('disputes.decided') },
                      })
                    )
                  }
                />
              </div>
            </div>
          )}
        </div>
      </div>
      {toast && <Toast message={toast} onDone={clearToast} />}
    </AdminLayout>
  )
}
