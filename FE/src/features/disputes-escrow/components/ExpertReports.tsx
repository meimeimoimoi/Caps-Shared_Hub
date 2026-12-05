import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { LoadError } from '@/components/ui/feedback/load-error'
import { useFormatters } from '@/hooks/useFormatters'
import { ApiError } from '@/lib/api-client'
import { AdminCaseChat } from '@/features/review-case/components/CaseChat'
import { getUsers } from '@/features/user-management/api/usersApi'
import { usersKeys } from '@/features/user-management/api/queryKeys'
import type { ManagedUser } from '@/features/user-management/types'
import { getExpertNames, type ExpertInfo } from '../api/bankReviewApi'
import {
  closeExpertReport,
  getExpertReports,
  type ExpertReport,
} from '../api/disputesApi'
import { disputesKeys } from '../api/queryKeys'
import { caseCode } from '@/features/review-case/mapper'

const MIN_OUTCOME = 10

/**
 * Clients' reports about experts (suspected fraud or abuse). Staff act on their own pages (hold the payout,
 * lock the account), then close the report here with what they did.
 */
export function ExpertReports() {
  const { t } = useTranslation(['admin', 'common'])
  const format = useFormatters()
  const client = useQueryClient()
  const [closed, setClosed] = useState(false)
  const reports = useQuery({
    queryKey: disputesKeys.reports(closed),
    queryFn: ({ signal }) => getExpertReports(closed, signal),
  })
  const names = useQuery({
    queryKey: [...disputesKeys.all, 'expert-names'],
    queryFn: ({ signal }) => getExpertNames(signal),
  })
  // Who reported, so staff can ask the client for more evidence; same cache as the users page
  const users = useQuery({
    queryKey: usersKeys.all,
    queryFn: ({ signal }) => getUsers(signal),
  })
  const at = (iso: string) =>
    format.timestamp(iso, 'Asia/Ho_Chi_Minh', {
      dateStyle: 'medium',
      timeStyle: 'short',
    })

  return (
    <section className="mt-8" aria-label={t('reports.title')}>
      <div className="flex flex-wrap items-end gap-3">
        <CustomSelect
          label={t('disputes.col.status')}
          value={closed ? 'closed' : 'open'}
          onChange={(v) => setClosed(v === 'closed')}
          options={[
            { value: 'open', label: t('reports.open') },
            { value: 'closed', label: t('reports.closed') },
          ]}
          className="min-w-40 max-sm:w-full"
        />
      </div>
      {reports.error ? (
        <LoadError className="mt-6" error={reports.error} />
      ) : reports.isLoading ? (
        <p role="status" className="text-fg-muted mt-6">
          {t('common:loading')}
        </p>
      ) : !reports.data?.length ? (
        <EmptyState title={t(closed ? 'reports.noneClosed' : 'reports.none')} />
      ) : (
        <ul className="mt-6 space-y-4" aria-label={t('reports.title')}>
          {reports.data.map((r) => (
            <ReportItem
              key={r.id}
              report={r}
              expert={names.data?.get(r.expertUserId) ?? null}
              reporter={users.data?.find((u) => u.id === r.reporterUserId) ?? null}
              at={at}
              onClosed={() =>
                client.invalidateQueries({
                  queryKey: [...disputesKeys.all, 'reports'],
                })
              }
            />
          ))}
        </ul>
      )}
    </section>
  )
}

function ReportItem({
  report: r,
  expert,
  reporter,
  at,
  onClosed,
}: {
  report: ExpertReport
  expert: ExpertInfo | null
  reporter: ManagedUser | null
  at: (iso: string) => string
  onClosed: () => void
}) {
  const { t } = useTranslation(['admin', 'common'])
  const id = useId()
  const [outcome, setOutcome] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [showChat, setShowChat] = useState(false)
  const close = useMutation({
    mutationFn: () => closeExpertReport(r.reviewCaseId, outcome.trim()),
    onSuccess: onClosed,
  })
  const tooShort = submitted && outcome.trim().length < MIN_OUTCOME
  // Known codes get staff wording; anything else keeps the server text
  const known: Record<string, string> = {
    EXPERT_REPORT_CLOSED: t('reports.errors.EXPERT_REPORT_CLOSED'),
    REPORT_REASON_INVALID: t('reports.errors.REPORT_REASON_INVALID'),
  }
  const serverError = !close.error
    ? null
    : close.error instanceof ApiError && close.error.code
      ? (known[close.error.code] ?? close.error.message)
      : close.error.message

  return (
    <li className="paper min-w-0 space-y-4 p-4 [overflow-wrap:anywhere]">
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-3 text-sm">
        <dt className="text-fg-muted">{t('reports.expert')}</dt>
        <dd>{expert?.name ?? <span className="num">{r.expertUserId}</span>}</dd>
        {/* Only staff see this; the expert is never told who reported them */}
        <dt className="text-fg-muted">{t('reports.reporter')}</dt>
        <dd>
          <Link
            to={`/admin/users?user=${r.reporterUserId}`}
            className="underline-offset-2 hover:underline"
          >
            {reporter ? `${reporter.name} · ${reporter.email}` : r.reporterUserId}
          </Link>
        </dd>
        <dt className="text-fg-muted">{t('disputes.col.caseId')}</dt>
        <dd className="num">{caseCode(r.reviewCaseId)}</dd>
        <dt className="text-fg-muted">{t('reports.at')}</dt>
        <dd className="num">{at(r.createdAt)}</dd>
        <dt className="text-fg-muted">{t('reports.reason')}</dt>
        <dd className="text-fg-strong whitespace-pre-wrap">{r.reason}</dd>
        {r.closedAt && (
          <>
            <dt className="text-fg-muted">{t('reports.outcome')}</dt>
            <dd className="text-fg-strong whitespace-pre-wrap">{r.outcome}</dd>
            <dt className="text-fg-muted">{t('reports.closedAt')}</dt>
            <dd className="num">{at(r.closedAt)}</dd>
          </>
        )}
      </dl>
      {/* The evidence is usually already in the case: what the two parties wrote to each other */}
      <div>
        <button
          type="button"
          aria-expanded={showChat}
          onClick={() => setShowChat((v) => !v)}
          className="btn btn-secondary text-sm"
        >
          {t(showChat ? 'reports.hideChat' : 'reports.showChat')}
        </button>
        {showChat && (
          <div className="mt-3">
            <AdminCaseChat caseId={r.reviewCaseId} />
          </div>
        )}
      </div>
      {!r.closedAt && (
        <form
          noValidate
          className="border-border space-y-3 border-t pt-4"
          onSubmit={(e) => {
            e.preventDefault()
            setSubmitted(true)
            if (outcome.trim().length >= MIN_OUTCOME && !close.isPending)
              close.mutate()
          }}
        >
          <div className="flex flex-wrap gap-2 text-sm">
            <Link to={`/admin/escrow?recipient=${r.expertUserId}`} className="btn btn-secondary no-underline">
              {t('reports.holdPayout')}
            </Link>
            <Link to={`/admin/users?user=${r.expertUserId}`} className="btn btn-secondary no-underline">
              {t('reports.lockAccount')}
            </Link>
            <Link
              to={`/admin/experts?q=${encodeURIComponent(expert?.email ?? '')}`}
              className="btn btn-secondary no-underline"
            >
              {t('reports.viewExpert')}
            </Link>
          </div>
          <label
            htmlFor={`${id}-outcome`}
            className="text-fg-strong block font-semibold"
          >
            {t('reports.outcomeLabel')}
          </label>
          <textarea
            id={`${id}-outcome`}
            rows={2}
            maxLength={2000}
            value={outcome}
            aria-invalid={tooShort}
            aria-describedby={
              tooShort || serverError ? `${id}-error` : undefined
            }
            onChange={(e) => setOutcome(e.target.value)}
            className="border-border-control bg-paper w-full resize-y rounded-md border px-3 py-2"
          />
          {(tooShort || serverError) && (
            <p id={`${id}-error`} role="alert" className="text-danger text-sm">
              {tooShort
                ? t('reports.outcomeShort', { min: MIN_OUTCOME })
                : serverError}
            </p>
          )}
          <button
            type="submit"
            disabled={close.isPending}
            className="btn btn-press btn-primary"
          >
            {t('reports.close')}
          </button>
        </form>
      )}
    </li>
  )
}
