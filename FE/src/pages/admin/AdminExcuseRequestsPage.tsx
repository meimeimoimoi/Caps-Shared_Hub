import { useTableSort } from '@/hooks/useTableSort'
import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { RowAction } from '@/components/ui/actions/row-action'
import { CircleX, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AdminLayout } from '@/app/layouts/admin/AdminLayout'
import { useAdminNav } from '@/app/layouts/admin/useAdminNav'
import { PageHeader } from '@/components/ui/layout/page-header'
import { LoadError } from '@/components/ui/feedback/load-error'
import { SkeletonRows } from '@/components/ui/display/skeleton-rows'
import {
  declineExcuse,
  excuseViolation,
  getExcuseFile,
  getExcuseRequests,
} from '@/features/expert-vetting/api/adminApi'
import { adminKeys } from '@/features/expert-vetting/api/queryKeys'
import {
  DeclineExcuseDialog,
  ExcuseDialog,
} from '@/features/expert-vetting/components/ExpertViolationsSection'
import { ExcuseFiles } from '@/features/expert-vetting/components/ExcuseFiles'
import type { ExcuseRequest } from '@/features/expert-vetting/types'
import { foldVietnamese, formatDateTime } from '@/features/expert-vetting/utils/applications'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { ListSearchInput } from '@/components/ui/forms/list-toolbar'
import { caseCode } from '@/features/review-case/mapper'
import { caseParties } from '@/features/disputes-escrow/api/disputesApi'
import { downloadSourceFile } from '@/features/review-case/api/reviewCaseApi'
import { useDocumentTypes } from '@/features/marketplace/hooks/useDocumentTypes'

/** Force-majeure excuse requests from experts, oldest first: read the reason and evidence, then excuse or decline. */
export default function AdminExcuseRequestsPage() {
  const nav = useAdminNav()
  const { t } = useTranslation(['admin', 'common'])
  const qc = useQueryClient()
  const requests = useQuery({
    queryKey: adminKeys.excuseRequests(),
    queryFn: ({ signal }) => getExcuseRequests(signal),
  })
  const [excusing, setExcusing] = useState<ExcuseRequest | null>(null)
  const [declining, setDeclining] = useState<ExcuseRequest | null>(null)
  const [query, setQuery] = useState('')

  // Both decisions take the request off the queue and change the expert's points shown elsewhere
  const refresh = (r: ExcuseRequest) =>
    Promise.all([
      qc.invalidateQueries({ queryKey: adminKeys.excuseRequests() }),
      qc.invalidateQueries({ queryKey: adminKeys.violations(r.expertProfileId) }),
    ])

  const all = requests.data ?? []
  // The booked document type per case, so a withdrawal over a pricier file can be checked against the file sent
  const caseIds = all.map((r) => r.violation.reviewCaseId)
  const parties = useQuery({
    queryKey: [...adminKeys.excuseRequests(), 'parties', caseIds],
    queryFn: ({ signal }) => caseParties(caseIds, signal),
    enabled: caseIds.length > 0,
  })
  const documentTypes = useDocumentTypes()
  const bookedType = (caseId: string) => {
    const code = parties.data?.find((p) => p.reviewCaseId === caseId)?.documentType
    return code ? (documentTypes?.find((x) => x.code === code)?.name ?? code) : null
  }
  // Short queue: filter here by expert name, email or case code (what the email and the drawer show)
  const q = foldVietnamese(query.trim())
  const rows = q
    ? all.filter((r) =>
        [r.expertName ?? '', r.expertEmail ?? '', caseCode(r.violation.reviewCaseId)].some((text) =>
          foldVietnamese(text).includes(q)
        )
      )
    : all
  const sorted = useTableSort(rows, {
    expert: (row) => row.expertName ?? row.expertEmail,
    requested: (row) => Date.parse(row.violation.excuseRequestedAt ?? ''),
  })

  return (
    <AdminLayout
      {...nav}
      section="excuseRequests"
      breadcrumb={t('excuseRequests.title')}
    >
      <PageHeader
        title={t('excuseRequests.title')}
        help={t('excuseRequests.help')}
        helpLabel={t('excuseRequests.title')}
        badge={
          requests.data && (
            <span className="text-fg-muted num text-sm">
              {t('excuseRequests.count', { count: all.length })}
            </span>
          )
        }
      />
      <ListSearchInput
        label={t('excuseRequests.search')}
        className="mt-6"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={t('excuseRequests.search')}
      />

      <section className="bg-paper border-border-subtle mt-5 overflow-x-auto rounded-2xl border">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="text-fg-muted border-border-subtle border-b text-xs">
            <tr>
              <SortableTh column="expert" sort={sorted.sort} onSort={sorted.onSort} className="px-4 py-3 font-medium">{t('excuseRequests.expert')}</SortableTh>
              <th scope="col" className="px-4 py-3 font-medium">{t('excuseRequests.violation')}</th>
              <th scope="col" className="px-4 py-3 font-medium">{t('excuseRequests.request')}</th>
              <SortableTh column="requested" sort={sorted.sort} onSort={sorted.onSort} className="px-4 py-3 font-medium">{t('excuseRequests.requestedAt')}</SortableTh>
              <th scope="col" className="px-4 py-3 text-right font-medium">
                {t('listUi.actions')}
              </th>
            </tr>
          </thead>
          <tbody className="divide-border-subtle divide-y">
            {sorted.rows.map((r) => {
              const v = r.violation
              // Used up: excusing would fail, so only declining is offered
              const usedUp = r.excusesLeft <= 0
              // Asked before 2026-12-20, when an upheld complaint could still be excused
              const refused = v.kind === 'DISPUTE_UPHELD'
              return (
                <tr key={`${v.reviewCaseId}-${v.kind}`} className="data-row align-top">
                  <td className="px-4 py-3">
                    <p className="text-fg-strong font-semibold">{r.expertName ?? '—'}</p>
                    <p className="text-fg-muted text-xs">{r.expertEmail}</p>
                    {usedUp && (
                      <span className="bg-warning-soft text-warning num mt-2 inline-block rounded-full px-2 py-0.5 text-xs font-medium">
                        {t('excuseRequests.limitReached')}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <p className="text-fg-strong">
                      {t(`experts.violations.kind.${v.kind}`)}{' '}
                      <span className="num">{t('experts.violations.plus', { count: v.points })}</span>
                    </p>
                    <p className="text-fg-muted num text-xs">
                      {t('experts.violations.case', { id: caseCode(v.reviewCaseId) })}
                      {' · '}
                      {formatDateTime(v.occurredAt)}
                    </p>
                    <BookedDocument caseId={v.reviewCaseId} type={bookedType(v.reviewCaseId)} />
                  </td>
                  <td className="max-w-md px-4 py-3">
                    <p className="text-fg break-words whitespace-pre-wrap">{v.excuseRequest}</p>
                    <ExcuseFiles
                      files={v.excuseFiles}
                      load={(id) => getExcuseFile(r.expertProfileId, v.reviewCaseId, id)}
                    />
                  </td>
                  <td className="text-fg-muted num px-4 py-3 text-xs whitespace-nowrap">
                    {v.excuseRequestedAt && formatDateTime(v.excuseRequestedAt)}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-2">
                      <RowAction
                        label={t('experts.violations.excuse')}
                        icon={ShieldCheck}
                        hint={
                          refused
                            ? t(
                                'experts.violations.errors.VIOLATION_NOT_EXCUSABLE'
                              )
                            : usedUp
                              ? t('excuseRequests.limitReachedHint')
                              : undefined
                        }
                        disabled={usedUp || refused}
                        onClick={() => setExcusing(r)}
                      />
                      <RowAction
                        label={t('experts.violations.decline')}
                        icon={CircleX}
                        onClick={() => setDeclining(r)}
                      />
                    </div>
                  </td>
                </tr>
              )
            })}
            {requests.isLoading && <SkeletonRows cols={5} />}
            {!requests.isLoading && rows.length === 0 && (
              <tr>
                <td colSpan={5} className="text-fg-muted px-4 py-10 text-center">
                  {requests.isError ? (
                    <LoadError error={requests.error} />
                  ) : all.length > 0 ? (
                    <EmptyState appearance="accent" title={t('excuseRequests.noResults')} />
                  ) : (
                    <EmptyState appearance="accent" title={t('excuseRequests.empty')} />
                  )}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      {declining && (
        <DeclineExcuseDialog
          expertName={declining.expertName ?? '—'}
          onConfirm={async () => {
            await declineExcuse(
              declining.expertProfileId,
              declining.violation.reviewCaseId,
              declining.violation.kind
            )
            await refresh(declining)
          }}
          onClose={() => setDeclining(null)}
        />
      )}
      {excusing && (
        <ExcuseDialog
          violation={excusing.violation}
          onConfirm={async (reason) => {
            await excuseViolation(
              excusing.expertProfileId,
              excusing.violation.reviewCaseId,
              excusing.violation.kind,
              reason
            )
            await refresh(excusing)
          }}
          onClose={() => setExcusing(null)}
        />
      )}
    </AdminLayout>
  )
}

/** The type the client booked and the file they sent, side by side for the reviewer. */
function BookedDocument({ caseId, type }: { caseId: string; type: string | null }) {
  const { t } = useTranslation('admin')
  const [failed, setFailed] = useState(false)
  const open = async () => {
    setFailed(false)
    // Open the tab first: a window opened after an await is blocked as a popup
    const tab = window.open('', '_blank')
    try {
      const url = URL.createObjectURL(await downloadSourceFile(caseId, 'admin'))
      if (tab) tab.location.href = url
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch {
      tab?.close()
      setFailed(true)
    }
  }
  return (
    <div className="mt-2 text-xs">
      {type && <p className="text-fg">{t('excuseRequests.bookedType', { type })}</p>}
      <button
        type="button"
        onClick={() => void open()}
        className="text-accent-text inline-flex items-center gap-1 underline underline-offset-4 hover:no-underline"
      >
        {t('excuseRequests.sourceFile')}
      </button>
      {failed && (
        <p role="alert" className="text-danger mt-1">
          {t('excuseRequests.sourceFailed')}
        </p>
      )}
    </div>
  )
}
