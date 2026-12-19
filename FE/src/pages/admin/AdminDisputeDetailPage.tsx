import { useQuery } from '@tanstack/react-query'
import { getUsers } from '@/features/user-management/api/usersApi'
import { usersKeys } from '@/features/user-management/api/queryKeys'
import { getExperts } from '@/features/expert-vetting/api/adminApi'
import { adminKeys } from '@/features/expert-vetting/api/queryKeys'
import { hasAnyPermission, Permission, useAuthStore } from '@/features/auth'
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, RefreshCw, History, ChevronDown } from 'lucide-react'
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
import { CaseAttachments } from '@/features/review-case/components/CaseAttachments'
import { CaseEvidence } from '@/features/review-case/components/CaseEvidence'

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
        <Link
          to="/admin/disputes"
          className="text-accent-text mt-3 inline-block underline"
        >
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
      <div className="mx-auto w-full max-w-[1440px] min-w-0">
        <Link
          to="/admin/disputes"
          className="text-fg-muted hover:text-accent-text mb-5 inline-flex items-center gap-2 text-sm no-underline"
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
              showIndicator={false}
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
              className="btn btn-secondary min-w-32"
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
        <div className="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
          <div className="min-w-0 space-y-6">
            <section
              className="paper overflow-hidden"
              aria-label={t('disputes.ui.information')}
            >
              <div className="divide-border-subtle grid divide-y sm:grid-cols-2 sm:divide-x sm:divide-y-0">
                {[
                  [
                    t('disputes.meta.client'),
                    customerName,
                    customer?.email ?? dispute.client,
                  ],
                  [
                    t('disputes.meta.expert'),
                    dispute.expert ?? '—',
                    expertEmail,
                  ],
                ].map(([label, name, email]) => (
                  <div key={label} className="min-w-0 p-5 md:p-6">
                    <div className="text-fg-muted text-sm">{label}</div>
                    <p className="text-fg-strong mt-2 text-base font-semibold break-words">
                      {name}
                    </p>
                    {email && email !== name && (
                      <p className="text-fg-muted mt-1 text-sm break-all">
                        {email}
                      </p>
                    )}
                  </div>
                ))}
              </div>
              <dl className="border-border-subtle bg-sunken/30 grid gap-4 border-t p-5 text-sm sm:grid-cols-2 md:px-6">
                {[
                  [t('disputes.ui.opened'), dispute.openedAt],
                  ...(dispute.decideBy
                    ? [[t('disputes.ui.deadline'), dispute.decideBy]]
                    : []),
                ].map(([label, date]) => (
                  <div key={label}>
                    <dt className="text-fg-muted">{label}</dt>
                    <dd className="text-fg-strong mt-1.5 font-medium tabular-nums">
                      {formatDateTime(date)}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>

            {evidence && (
              <section className="paper p-5 md:p-6">
                <h2 className="font-serif text-xl font-semibold">
                  {t('disputes.evidence')}
                </h2>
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
              </section>
            )}

            <section className="paper overflow-hidden">
              <div className="p-5 md:p-6">
                {/* No icon: sibling section headings carry none */}
                <h2 className="font-serif text-xl font-semibold">
                  {t('disputes.complaint.title')}
                </h2>
                <dl className="divide-border-subtle mt-3 divide-y text-sm">
                  {[
                    [t('disputes.complaint.issue'), complaint.issue],
                    [
                      t('disputes.complaint.description'),
                      complaint.description,
                    ],
                    // TODO(api): download links for the case files (admin attachments endpoint)
                    ...(complaint.attachment
                      ? [
                          [
                            t('disputes.complaint.attachment'),
                            <span
                              key="file"
                              className="underline underline-offset-4"
                            >
                              {complaint.attachment}
                            </span>,
                          ],
                        ]
                      : []),
                  ].map(([label, value]) => (
                    <div
                      key={label as string}
                      className="grid gap-2 py-4 sm:grid-cols-[140px_minmax(0,1fr)] sm:gap-5"
                    >
                      <dt className="text-fg-muted">{label}</dt>
                      <dd className="text-fg-strong break-words whitespace-pre-wrap">
                        {value}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
              {/* Keep both parties' statements together for comparison. */}
              {dispute.decideBy && (
                <div className="border-border-subtle border-t p-5 md:p-6">
                  <h2 className="font-serif text-xl font-semibold">
                    {t('disputes.expertSide.title')}
                  </h2>
                  <dl className="divide-border-subtle mt-3 divide-y text-sm">
                    {[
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
                    ].map(([label, value]) => (
                      <div
                        key={label}
                        className="grid gap-2 py-4 sm:grid-cols-[140px_minmax(0,1fr)] sm:gap-5"
                      >
                        <dt className="text-fg-muted">{label}</dt>
                        <dd className="text-fg-strong break-words whitespace-pre-wrap">
                          {value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}
            </section>

            {/* A real case: the locked versions side by side, the errors listed and who did what */}
            {dispute.decideBy && (
              <CaseEvidence caseId={dispute.id} scope="admin" />
            )}
            {/* The files both parties added and the document under review */}
            {dispute.decideBy && (
              <CaseAttachments
                caseId={dispute.id}
                scope="admin"
                presentation="review"
                sourceFileName={dispute.sourceFileName}
                dispute={
                  dispute.clientUserId
                    ? {
                        clientUserId: dispute.clientUserId,
                        openedAt: dispute.openedAt,
                      }
                    : undefined
                }
              />
            )}

            {dispute.history.length > 0 && (
              <details className="paper group">
                <summary className="rounded-control focus-visible:outline-accent flex cursor-pointer list-none items-center gap-3 p-5 font-semibold md:p-6 [&::-webkit-details-marker]:hidden">
                  <History
                    size={18}
                    className="text-fg-muted"
                    aria-hidden="true"
                  />
                  {t('disputes.auditLog')}
                  <ChevronDown
                    size={18}
                    aria-hidden="true"
                    className="text-fg-muted ml-auto transition-transform group-open:rotate-180"
                  />
                </summary>
                <div className="border-border-subtle border-t p-5 md:p-6">
                  <HistoryTab variant="panel" history={dispute.history} />
                </div>
              </details>
            )}
          </div>

          <div className="min-w-0 xl:sticky xl:top-24">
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
      </div>
      {toast && <Toast message={toast} onDone={clearToast} />}
    </AdminLayout>
  )
}
