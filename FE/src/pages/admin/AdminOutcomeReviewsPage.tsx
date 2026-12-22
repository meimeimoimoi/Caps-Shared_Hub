import { useId, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { AdminLayout } from '@/app/layouts/admin/AdminLayout'
import { useAdminNav } from '@/app/layouts/admin/useAdminNav'
import { SkeletonRows } from '@/components/ui/display/skeleton-rows'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { LoadError } from '@/components/ui/feedback/load-error'
import { ListFilter, ListToolbar } from '@/components/ui/forms/list-toolbar'
import { PageHeader } from '@/components/ui/layout/page-header'
import { OperationsUnavailable } from '@/features/disputes-escrow/components/OperationsUnavailable'
import {
  decideOutcomeReview,
  getOutcomeReview,
  listOutcomeReviews,
} from '@/features/review-case/api/reviewCaseApi'
import { CaseAttachments } from '@/features/review-case/components/CaseAttachments'
import { AdminCaseChat } from '@/features/review-case/components/CaseChat'
import { CaseEvidence } from '@/features/review-case/components/CaseEvidence'
import { TextAction } from '@/features/review-case/components/CompensationClaim'
import {
  OutcomeReviewDetails,
  outcomeTone,
} from '@/features/review-case/components/OutcomeReview'
import { reviewCaseKeys } from '@/features/review-case/hooks/useReviewCases'
import { caseCode } from '@/features/review-case/mapper'
import type { OutcomeSplitDto } from '@/features/review-case/types'
import { useCaseFormat } from '@/features/review-case/ui'

const COLUMNS = ['case', 'by', 'ended', 'fee', 'decideBy', 'status'] as const

/** Cases a deadline ended and a party contests: an admin has the last word on the money. */
export default function AdminOutcomeReviewsPage() {
  const nav = useAdminNav()
  const { id } = useParams()
  const { t } = useTranslation('reviewCase')
  return (
    <AdminLayout
      {...nav}
      section="outcomeReviews"
      breadcrumb={t('outcome.admin.title')}
    >
      {nav.disputesUnavailable ? (
        <>
          <PageHeader title={t('outcome.admin.title')} />
          <OperationsUnavailable area="disputes" />
        </>
      ) : id ? (
        <ReviewDetail key={id} caseId={id} />
      ) : (
        <ReviewList />
      )}
    </AdminLayout>
  )
}

function ReviewDetail({ caseId }: { caseId: string }) {
  const { t } = useTranslation('reviewCase')
  const { data, isPending, error } = useQuery({
    queryKey: reviewCaseKeys.outcome(caseId, 'admin'),
    queryFn: ({ signal }) => getOutcomeReview(caseId, signal),
  })
  return (
    <>
      <Link
        to="/admin/outcome-reviews"
        className="text-fg-muted hover:text-accent-text mb-5 inline-flex items-center gap-2 text-sm no-underline"
      >
        <ArrowLeft size={16} aria-hidden="true" />
        {t('outcome.admin.back')}
      </Link>
      <PageHeader
        title={`${t('outcome.admin.title')} · ${caseCode(caseId)}`}
        help={t('outcome.admin.help')}
        badge={
          data && (
            <StatusBadge
              showIndicator={false}
              status={{
                label: t(`outcome.status.${data.review.status}`),
                tone: outcomeTone[data.review.status],
              }}
            />
          )
        }
      />
      <div className="mt-6 space-y-6">
        {isPending ? (
          <p role="status" className="text-fg-muted text-sm">
            {t('live.loading')}
          </p>
        ) : error || !data ? (
          <LoadError error={error} />
        ) : (
          <>
            <section className="paper space-y-4 p-5 text-sm md:p-6">
              <dl className="flex flex-wrap gap-x-8 gap-y-3">
                <Fact
                  label={t('outcome.admin.col.ended')}
                  value={t(
                    `evidence.status.${data.caseStatus}` as 'evidence.status.TERMINATED'
                  )}
                />
                <Fact
                  label={t('outcome.client')}
                  value={data.requesterEmail ?? '—'}
                />
              </dl>
              <OutcomeReviewDetails review={data.review} />
              {data.review.status === 'OPEN' ? (
                <Decision caseId={caseId} splits={data.splits} />
              ) : (
                <div className="border-border-subtle border-t pt-4">
                  <p className="text-fg-muted">
                    {t('outcome.admin.finalSplit')}
                  </p>
                  <Amounts split={data.splits[0]} />
                </div>
              )}
            </section>
            <CaseEvidence caseId={caseId} scope="admin" />
            <CaseAttachments
              caseId={caseId}
              scope="admin"
              presentation="review"
            />
            <AdminCaseChat caseId={caseId} />
          </>
        )}
      </div>
    </>
  )
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-1">
      <dt className="text-fg-muted">{label}</dt>
      <dd className="text-fg-strong font-semibold break-all">{value}</dd>
    </div>
  )
}

function Amounts({ split }: { split: OutcomeSplitDto }) {
  const { t } = useTranslation('reviewCase')
  const f = useCaseFormat()
  return (
    <span className="text-fg num mt-1 block">
      {t('outcome.admin.amounts', {
        client: f.money(split.clientRefund),
        expert: f.money(split.expertAmount),
        platform: f.money(split.platformFee),
      })}
    </span>
  )
}

function Decision({
  caseId,
  splits,
}: {
  caseId: string
  splits: OutcomeSplitDto[]
}) {
  const { t } = useTranslation('reviewCase')
  const name = useId()
  const [row, setRow] = useState<string | null>(null)
  return (
    <div className="border-border-subtle space-y-4 border-t pt-4">
      <fieldset className="space-y-2">
        <legend className="text-fg-strong mb-2 font-semibold">
          {t('outcome.admin.splitLabel')}
        </legend>
        {splits.map((split) => (
          <label
            key={split.row}
            className="border-border-subtle has-[:checked]:border-accent has-[:checked]:bg-accent-soft/40 flex cursor-pointer items-start gap-3 rounded-lg border p-3"
          >
            <input
              type="radio"
              name={name}
              value={split.row}
              checked={row === split.row}
              onChange={() => setRow(split.row)}
              className="mt-1"
            />
            <span>
              <span className="text-fg-strong font-semibold">
                {t(`outcome.admin.split.${split.row}`)}
              </span>
              <Amounts split={split} />
            </span>
          </label>
        ))}
      </fieldset>
      <TextAction
        label={t('outcome.admin.noteLabel')}
        actions={[
          {
            label: t('outcome.admin.submit'),
            blocked: row ? undefined : t('outcome.admin.splitRequired'),
            run: (note) =>
              decideOutcomeReview(caseId, row === 'CURRENT' ? null : row, note),
          },
        ]}
      />
    </div>
  )
}

function ReviewList() {
  const { t } = useTranslation('reviewCase')
  const f = useCaseFormat()
  const [status, setStatus] = useState('open')
  const closed = status === 'closed'
  const reviews = useQuery({
    queryKey: reviewCaseKeys.outcomes(closed),
    queryFn: ({ signal }) => listOutcomeReviews(closed, signal),
    refetchInterval: 60_000,
  })
  return (
    <>
      <PageHeader
        title={t('outcome.admin.title')}
        help={t('outcome.admin.help')}
      />
      <ListToolbar className="mt-6">
        <ListFilter
          label={t('outcome.admin.col.status')}
          value={status}
          onChange={setStatus}
          options={[
            { value: 'open', label: t('outcome.admin.open') },
            { value: 'closed', label: t('outcome.admin.closed') },
          ]}
          className="w-full sm:w-64 [&>span]:sr-only"
        />
      </ListToolbar>
      <section className="paper mt-5 overflow-x-auto">
        {reviews.isError ? (
          <div className="p-6">
            <LoadError error={reviews.error} />
          </div>
        ) : reviews.data?.length === 0 ? (
          <EmptyState title={t('outcome.admin.none')} />
        ) : (
          <table className="w-full min-w-[820px] text-sm">
            <caption className="sr-only">{t('outcome.admin.title')}</caption>
            <thead>
              <tr className="bg-sunken text-fg-muted [&>th]:px-4 [&>th]:py-4 [&>th]:text-left [&>th]:font-semibold">
                {COLUMNS.map((col) => (
                  <th key={col} scope="col">
                    {t(`outcome.admin.col.${col}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {!reviews.data && <SkeletonRows cols={COLUMNS.length} rows={4} />}
              {reviews.data?.map(({ review, ...x }) => (
                <tr
                  key={review.id}
                  className="border-border-subtle border-t [&>td]:px-4 [&>td]:py-5"
                >
                  <td>
                    <Link
                      to={`/admin/outcome-reviews/${x.reviewCaseId}`}
                      className="text-accent-text font-semibold"
                    >
                      {caseCode(x.reviewCaseId)}
                    </Link>
                  </td>
                  <td>
                    {t(review.byClient ? 'outcome.client' : 'outcome.expert')}
                  </td>
                  <td>
                    {t(
                      `evidence.status.${x.caseStatus}` as 'evidence.status.TERMINATED'
                    )}
                  </td>
                  <td className="num">{f.money(x.fee)}</td>
                  <td className="num">{f.at(review.decideBy)}</td>
                  <td>
                    <StatusBadge
                      showIndicator={false}
                      status={{
                        label: t(`outcome.status.${review.status}`),
                        tone: outcomeTone[review.status],
                      }}
                    />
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
