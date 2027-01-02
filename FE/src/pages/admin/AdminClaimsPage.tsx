import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { useTableSort } from '@/hooks/useTableSort'
import { useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Printer } from 'lucide-react'
import { AdminLayout } from '@/app/layouts/admin/AdminLayout'
import { useAdminNav } from '@/app/layouts/admin/useAdminNav'
import { SkeletonRows } from '@/components/ui/display/skeleton-rows'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { LoadError } from '@/components/ui/feedback/load-error'
import { ListFilter, ListToolbar } from '@/components/ui/forms/list-toolbar'
import { PageHeader } from '@/components/ui/layout/page-header'
import { getExpertNames } from '@/features/disputes-escrow/api/bankReviewApi'
import { disputesKeys } from '@/features/disputes-escrow/api/queryKeys'
import { OperationsUnavailable } from '@/features/disputes-escrow/components/OperationsUnavailable'
import { listClaims } from '@/features/review-case/api/reviewCaseApi'
import {
  claimTone,
  CompensationClaim,
} from '@/features/review-case/components/CompensationClaim'
import { reviewCaseKeys } from '@/features/review-case/hooks/useReviewCases'
import { caseCode } from '@/features/review-case/mapper'
import { useCaseFormat } from '@/features/review-case/ui'

const COLUMNS = ['case', 'client', 'expert', 'total', 'sent', 'status'] as const

/** Compensation claims: the queue, and one claim with the case's evidence to print. */
export default function AdminClaimsPage() {
  const nav = useAdminNav()
  const { id } = useParams()
  const { t } = useTranslation('reviewCase')
  return (
    <AdminLayout {...nav} section="claims" breadcrumb={t('claim.admin.title')}>
      {nav.disputesUnavailable ? (
        <>
          <PageHeader title={t('claim.admin.title')} />
          <OperationsUnavailable area="disputes" />
        </>
      ) : id ? (
        <ClaimDetail caseId={id} />
      ) : (
        <ClaimList />
      )}
    </AdminLayout>
  )
}

function ClaimDetail({ caseId }: { caseId: string }) {
  const { t } = useTranslation('reviewCase')
  const sheet = useRef<HTMLDivElement>(null)
  return (
    <>
      <Link
        to="/admin/claims"
        className="text-fg-muted hover:text-accent-text mb-5 inline-flex items-center gap-2 text-sm no-underline"
      >
        <ArrowLeft size={16} aria-hidden="true" />
        {t('claim.admin.back')}
      </Link>
      <PageHeader
        title={`${t('claim.admin.title')} · ${caseCode(caseId)}`}
        actions={
          <button
            type="button"
            onClick={() => {
              // A folded section would be missing from the paper
              sheet.current
                ?.querySelectorAll('details')
                .forEach((x) => (x.open = true))
              window.print()
            }}
            className="btn btn-secondary"
          >
            <Printer size={16} aria-hidden="true" />
            {t('claim.admin.print')}
          </button>
        }
      />
      <div ref={sheet} className="print-sheet mt-6 space-y-6">
        <p className="hidden font-semibold print:block">
          {t('claim.admin.title')} · {caseId}
        </p>
        {/* No case files here: the originals open only for the admin holding a dispute, and a claim asks the
            admin to check papers, not to judge the amount (the client's fine notice is in the claim itself) */}
        <CompensationClaim caseId={caseId} role="admin" withEvidence />
      </div>
    </>
  )
}

function ClaimList() {
  const { t } = useTranslation('reviewCase')
  const f = useCaseFormat()
  const [status, setStatus] = useState('open')
  // Read once per mount: a check deadline a minute stale is fine for a flag
  const [now] = useState(Date.now)
  const closed = status === 'closed'
  const claims = useQuery({
    queryKey: reviewCaseKeys.claims(closed),
    queryFn: ({ signal }) => listClaims(closed, signal),
  })
  const names = useQuery({
    queryKey: [...disputesKeys.all, 'expert-names'],
    queryFn: ({ signal }) => getExpertNames(signal),
  })
  const sorted = useTableSort(claims.data ?? [], {
    case: (r) => caseCode(r.reviewCaseId),
    client: (r) => r.requesterEmail,
    expert: (r) => names.data?.get(r.expertUserId)?.name,
    total: ({ claim }) => claim.fineAmount + claim.lateInterestAmount + claim.fixingCostAmount,
    sent: (r) => Date.parse(r.claim.submittedAt),
    status: (r) => t(`claim.status.${r.claim.status}`),
  })
  return (
    <>
      <PageHeader title={t('claim.admin.title')} help={t('claim.admin.help')} />
      <ListToolbar className="mt-6">
        <ListFilter
          label={t('claim.admin.col.status')}
          value={status}
          onChange={setStatus}
          options={[
            { value: 'open', label: t('claim.admin.open') },
            { value: 'closed', label: t('claim.admin.closed') },
          ]}
          className="w-full sm:w-64 [&>span]:sr-only"
        />
      </ListToolbar>
      <section className="paper mt-5 overflow-x-auto">
        {claims.isError ? (
          <div className="p-6">
            <LoadError error={claims.error} />
          </div>
        ) : claims.data?.length === 0 ? (
          <EmptyState appearance="accent" title={t('claim.admin.none')} />
        ) : (
          <table className="w-full min-w-[820px] text-sm">
            <caption className="sr-only">{t('claim.admin.title')}</caption>
            <thead>
              <tr className="bg-sunken text-fg-muted [&>th]:px-4 [&>th]:py-4 [&>th]:text-left [&>th]:font-semibold">
                {COLUMNS.map((col) => (
                  <SortableTh key={col} column={col} {...sorted}>
                    {t(`claim.admin.col.${col}`)}
                  </SortableTh>
                ))}
              </tr>
            </thead>
            <tbody>
              {!claims.data && <SkeletonRows cols={COLUMNS.length} rows={4} />}
              {sorted.rows.map(({ claim, ...x }) => (
                <tr
                  key={claim.id}
                  className="data-row border-border-subtle border-t [&>td]:px-4 [&>td]:py-5"
                >
                  <td>
                    <Link
                      to={`/admin/claims/${x.reviewCaseId}`}
                      className="text-accent-text font-semibold"
                    >
                      {caseCode(x.reviewCaseId)}
                    </Link>
                  </td>
                  <td className="break-all">{x.requesterEmail ?? '—'}</td>
                  <td>{names.data?.get(x.expertUserId)?.name ?? '—'}</td>
                  <td className="num">
                    {f.money(
                      claim.fineAmount +
                        claim.lateInterestAmount +
                        claim.fixingCostAmount
                    )}
                  </td>
                  <td className="num">{f.at(claim.submittedAt)}</td>
                  <td>
                    <StatusBadge
                      showIndicator={false}
                      status={{
                        label: t(`claim.status.${claim.status}`),
                        tone: claimTone[claim.status],
                      }}
                    />
                    {claim.checkDueBy &&
                      Date.parse(claim.checkDueBy) <= now && (
                        <StatusBadge
                          showIndicator={false}
                          className="ml-2"
                          status={{
                            label: t('claim.admin.checkOverdue'),
                            tone: 'danger',
                          }}
                        />
                      )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  )
}
