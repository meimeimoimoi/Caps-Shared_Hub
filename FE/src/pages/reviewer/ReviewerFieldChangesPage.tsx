import { useTableSort } from '@/hooks/useTableSort'
import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { RowAction } from '@/components/ui/actions/row-action'
import { ClipboardCheck } from 'lucide-react'
import { Pagination } from '@/components/ui/navigation/pagination'
import { DEFAULT_PAGE_SIZE, PAGE_SIZE_OPTIONS } from '@/lib/pagination'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { PageHeader } from '@/components/ui/layout/page-header'
import { LoadError } from '@/components/ui/feedback/load-error'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { Modal } from '@/components/ui/feedback/modal'
import { SkeletonRows } from '@/components/ui/display/skeleton-rows'
import { ExcuseFiles } from '@/features/expert-vetting/components/ExcuseFiles'
import { useFieldLabel } from '@/features/expert-vetting/hooks/useLabels'
import { formatDateTime } from '@/features/expert-vetting/utils/applications'
import {
  decideFieldChange,
  FIELD_CRITERIA,
  fieldKeys,
  getFieldFile,
  getPendingFieldChanges,
  type FieldResult,
  type PendingFieldChange,
} from '@/features/expert-fields/api/fieldsApi'
import { fieldErrorText } from '@/features/expert-fields/errorText'
import { RequestResults, RequestTitle } from '@/features/expert-fields/components/RequestSummary'

/** Approved experts asking to add or replace a field, oldest first: read the evidence, then assess C1 and C4. */
export default function ReviewerFieldChangesPage() {
  const { t } = useTranslation('expertFields')
  const label = useFieldLabel()
  const requests = useQuery({
    queryKey: fieldKeys.pending,
    queryFn: ({ signal }) => getPendingFieldChanges(signal),
  })
  const [assessing, setAssessing] = useState<PendingFieldChange | null>(null)
  const rows = requests.data ?? []
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  const sorted = useTableSort(rows, { expert: (row) => row.expertName ?? row.expertEmail })
  const onExpertSort = (key: string) => {
    sorted.onSort(key)
    setPage(1)
  }
  const currentPage = Math.min(page, Math.max(1, Math.ceil(rows.length / pageSize)))
  const start = (currentPage - 1) * pageSize

  return (
    <div className="tabular-nums [&_h1]:font-sans [&_h1]:text-[30px]! max-sm:[&_h1]:text-[27px]!">
      <PageHeader
        title={t('review.title')}
        help={t('review.help')}
        helpLabel={t('review.title')}
        badge={
          requests.data && (
            <span className="bg-accent-soft text-accent-text rounded-lg px-3 py-1.5 text-sm font-semibold">
              {t('review.count', { count: rows.length })}
            </span>
          )
        }
      />
      <section className="bg-paper border-border-subtle mt-6 rounded-2xl border">
        <div className="overflow-x-auto rounded-xl">
        <table className="w-full min-w-[760px] text-left text-[13px]">
          <thead className="bg-sunken text-fg-muted border-border-subtle border-b">
            <tr>
              <SortableTh column="expert" sort={sorted.sort} onSort={onExpertSort} className="px-4 py-3 font-semibold">{t('review.expert')}</SortableTh>
              <th scope="col" className="px-4 py-3 font-semibold">{t('review.request')}</th>
              <th scope="col" className="px-4 py-3 font-semibold">{t('review.evidence')}</th>
              <th scope="col" className="px-4 py-3 text-right font-semibold">{t('review.actions')}</th>
            </tr>
          </thead>
          <tbody className="divide-border-subtle divide-y">
            {sorted.rows.slice(start, start + pageSize).map((row) => {
              const { request, previousRejection: previous } = row
              return (
                <tr key={request.id} className="data-row align-middle [&>td]:py-4">
                  <td className="px-4 py-3">
                    <p className="text-fg-strong font-semibold">{row.expertName ?? '—'}</p>
                    <p className="text-fg-muted text-xs">{row.expertEmail}</p>
                    {row.yearsExperience != null && (
                      <p className="num mt-1 text-xs">
                        {t('review.years', { count: row.yearsExperience })}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <p className="text-fg-strong font-medium">
                      <RequestTitle request={request} />
                    </p>
                    <p className="mt-1 text-xs">
                      {t('review.current', {
                        fields: row.currentFields.map(label).join(', ') || t('review.none'),
                      })}
                    </p>
                    <p className="text-fg-muted num mt-1 text-xs">
                      {t('requests.sentAt', { at: formatDateTime(request.submittedAt) })}
                    </p>
                  </td>
                  <td className="max-w-md px-4 py-3">
                    <p className="break-words whitespace-pre-wrap">{request.explanation}</p>
                    <ExcuseFiles
                      files={request.files}
                      load={(fileId) => getFieldFile('reviewer', request.id, fileId)}
                    />
                    {/* What the last round asked for, so the supplement can be checked against it */}
                    <RequestResults request={request} />
                    {previous && (
                      <details className="mt-2">
                        <summary className="text-warning cursor-pointer text-xs font-medium">
                          {t('review.previous', {
                            at: formatDateTime(previous.decidedAt ?? previous.submittedAt),
                          })}
                        </summary>
                        <RequestResults request={previous} />
                        {/* Old files, to spot the same paper sent again under a new name */}
                        <ExcuseFiles
                          files={previous.files}
                          load={(fileId) => getFieldFile('reviewer', previous.id, fileId)}
                        />
                      </details>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <RowAction
                      label={t('review.assess')}
                      icon={ClipboardCheck}
                      onClick={() => setAssessing(row)}
                    />
                  </td>
                </tr>
              )
            })}
            {requests.isLoading && <SkeletonRows cols={4} />}
            {!requests.isLoading && rows.length === 0 && (
              <tr>
                <td colSpan={4} className="text-fg-muted px-4 py-10 text-center">
                  {requests.isError ? (
                    <LoadError error={requests.error} />
                  ) : (
                    <EmptyState appearance="accent" title={t('review.empty')} />
                  )}
                </td>
              </tr>
            )}
          </tbody>
        </table>
        </div>
        {rows.length > 0 && (
          <Pagination
            page={currentPage}
            pageSize={pageSize}
            total={rows.length}
            onPageChange={setPage}
            pageSizeOptions={PAGE_SIZE_OPTIONS}
            onPageSizeChange={(size) => {
              setPageSize(size)
              setPage(1)
            }}
            label={t('review.title')}
          />
        )}
      </section>
      {assessing && <AssessDialog row={assessing} onClose={() => setAssessing(null)} />}
    </div>
  )
}

function AssessDialog({ row, onClose }: { row: PendingFieldChange; onClose: () => void }) {
  const { t } = useTranslation(['expertFields', 'common'])
  const label = useFieldLabel()
  const qc = useQueryClient()
  const { request } = row
  const [answers, setAnswers] = useState(() =>
    FIELD_CRITERIA.map((code) => ({ code, result: null as FieldResult | null, note: '' }))
  )
  const [tried, setTried] = useState(false)
  const decide = useMutation({
    mutationFn: () =>
      decideFieldChange(
        request,
        answers.map((a) => ({ code: a.code, result: a.result!, note: a.note.trim() }))
      ),
    onSuccess: onClose,
    // A refused decision also means the list is out of date
    onSettled: () => qc.invalidateQueries({ queryKey: fieldKeys.pending }),
  })
  const complete = answers.every((a) => a.result && a.note.trim())
  // Same order as the server: any fail, then any information request, then pass
  const outcome: FieldResult | null = answers.some((a) => !a.result)
    ? null
    : ((['FAIL', 'NEED_MORE_INFORMATION'] as const).find((r) =>
        answers.some((a) => a.result === r)
      ) ?? 'PASS')
  const set = (code: string, patch: { result?: FieldResult; note?: string }) =>
    setAnswers((list) => list.map((a) => (a.code === code ? { ...a, ...patch } : a)))

  return (
    <Modal
      title={<RequestTitle request={request} />}
      description={row.expertName ?? row.expertEmail ?? undefined}
      size="lg"
      noValidate
      preventClose={decide.isPending}
      onClose={onClose}
      onSubmit={() => {
        setTried(true)
        if (complete && !decide.isPending) decide.mutate()
      }}
      footer={
        <>
          <button
            type="button"
            disabled={decide.isPending}
            onClick={onClose}
            className="btn btn-press btn-secondary"
          >
            {t('common:actions.cancel')}
          </button>
          <button
            type="submit"
            disabled={decide.isPending}
            className={`btn btn-press disabled:opacity-60 ${outcome === 'FAIL' ? 'btn-danger' : 'btn-primary'}`}
          >
            {t('review.submit')}
          </button>
        </>
      }
    >
      {answers.map((a) => (
        <fieldset key={a.code} className="mt-5 min-w-0 border-0 p-0">
          <legend className="text-fg-strong text-sm font-semibold">
            {t(`criteria.${a.code}`, { field: label(request.field) })}
          </legend>
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2 text-sm">
            {(['PASS', 'NEED_MORE_INFORMATION', 'FAIL'] as const).map((r) => (
              <label
                key={r}
                className="inline-flex min-h-9 cursor-pointer items-center gap-2 has-disabled:cursor-not-allowed has-disabled:opacity-60"
              >
                <input
                  type="radio"
                  name={`result-${a.code}`}
                  checked={a.result === r}
                  disabled={r === 'NEED_MORE_INFORMATION' && !row.canAskForInformation}
                  onChange={() => set(a.code, { result: r })}
                  className="accent-accent size-4"
                />
                {t(`results.${r}`)}
              </label>
            ))}
          </div>
          <label className="mt-2 grid gap-2 text-sm font-semibold">
            {t('review.note')}
            <textarea
              rows={2}
              maxLength={2000}
              value={a.note}
              onChange={(e) => set(a.code, { note: e.target.value })}
              className="border-border-control rounded-control bg-paper resize-y border px-3 py-2 text-base font-normal"
            />
          </label>
        </fieldset>
      ))}
      {!row.canAskForInformation && <p className="mt-4 text-sm">{t('review.lastRound')}</p>}
      {outcome && (
        <p className="text-fg-strong mt-4 text-sm font-medium">{t(`review.outcome.${outcome}`)}</p>
      )}
      {tried && !complete && (
        <p role="alert" className="text-danger mt-3 text-sm">
          {t('review.incomplete')}
        </p>
      )}
      {decide.error && (
        <p role="alert" className="text-danger mt-3 text-sm">
          {fieldErrorText(decide.error)}
        </p>
      )}
    </Modal>
  )
}
