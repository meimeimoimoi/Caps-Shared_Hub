import { useTableSort } from '@/hooks/useTableSort'
import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { AdminLayout } from '@/app/layouts/admin/AdminLayout'
import { useAdminNav } from '@/app/layouts/admin/useAdminNav'
import { Toast } from '@/components/ui/feedback/toast'
import {
  errorToast,
  type ToastContent,
} from '@/components/ui/feedback/toast-content'
import { TemplateReview } from '@/features/knowledgeAdmin-templates/components/TemplateReview'
import { TemplatePreview } from '@/features/knowledgeAdmin-templates/components/TemplatePreview'
import { SubmissionParts } from '@/features/knowledgeAdmin-templates/components/SubmissionParts'
import { ApiError } from '@/lib/api-client'
import {
  useApprovedTemplates,
  useTemplateApprovals,
} from '@/features/review-checklists/hooks/useReviewChecklists'
import { formatDate } from '@/lib/utils'

export default function AdminReviewChecklistsPage() {
  const nav = useAdminNav()
  const { t } = useTranslation('admin')
  const [params, setParams] = useSearchParams()
  const id = params.get('id') ?? ''
  const { queue, detail, decision } = useTemplateApprovals(id)
  const showApproved = !id && params.get('tab') === 'approved'
  const approved = useApprovedTemplates(showApproved)
  const sorted = useTableSort(approved.data ?? [], {
    name: (row) => row.name,
    version: (row) => row.versionNo,
    decided: (row) => Date.parse(row.decidedAt ?? ''),
    status: (row) => row.status,
  })
  const [toast, setToast] = useState<ToastContent | null>(null)
  const [preview, setPreview] = useState(false)
  const [reason, setReason] = useState({ revision: '', text: '' })
  const template = detail.data
  const version = template?.versions[0]
  const revision = version?.revision
  const stale =
    params.has('revision') &&
    params.get('revision') !== revision &&
    detail.isSuccess
  const text = reason.revision === revision ? reason.text : ''
  const back = () => {
    setPreview(false)
    setParams({})
  }
  const decide = (action: 'APPROVE' | 'REJECT') => {
    if (
      !revision ||
      decision.isPending ||
      (action === 'REJECT' && !text.trim())
    )
      return
    decision.mutate(
      {
        expectedRevision: revision,
        decision: action,
        reason: action === 'REJECT' ? text.trim() : undefined,
      },
      {
        onSuccess: () => {
          back()
          setToast(
            t(
              action === 'APPROVE'
                ? 'templateApproval.approved'
                : 'templateApproval.rejected'
            )
          )
        },
        onError: (e) => {
          setToast(errorToast(
            e instanceof ApiError && e.code === 'WORKFLOW_EXPORT_UNAVAILABLE'
              ? t('templateApproval.fileUnavailable')
              : e.message
          ))
          void detail.refetch()
        },
      }
    )
  }
  const query = id ? detail : showApproved ? approved : queue
  return (
    <AdminLayout
      {...nav}
      section="reviewChecklists"
      activeView={showApproved ? 'approved' : 'pending'}
      breadcrumb={t('templateApproval.title')}
    >
      {id && (
        <button
          type="button"
          className="btn btn-ghost mb-4"
          onClick={back}
          disabled={decision.isPending}
        >
          ← {t('templateApproval.back')}
        </button>
      )}
      <h1 className="text-h1">
        {template?.title ?? t('templateApproval.title')}
      </h1>
      {query.isLoading && (
        <div className="paper mt-5 h-24 animate-pulse" role="status" />
      )}
      {(query.isError || stale) && (
        <p role="alert" className="text-danger mt-5">
          {t('templateApproval.loadError')}
        </p>
      )}
      {showApproved && approved.data && (
        <section className="paper mt-5 overflow-x-auto">
          {!approved.data.length ? (
            <EmptyState appearance="accent" title={t('templateApproval.approvedEmpty')} />
          ) : (
            <table className="w-full min-w-[36rem] text-left text-sm">
              <thead className="text-fg-muted">
                <tr>
                  <SortableTh column="name" sort={sorted.sort} onSort={sorted.onSort} className="p-4">{t('templateApproval.columns.template')}</SortableTh>
                  <SortableTh column="version" sort={sorted.sort} onSort={sorted.onSort} className="p-4">{t('templateApproval.columns.version')}</SortableTh>
                  <SortableTh column="status" sort={sorted.sort} onSort={sorted.onSort} className="p-4">{t('templateApproval.columns.status')}</SortableTh>
                  <SortableTh column="decided" sort={sorted.sort} onSort={sorted.onSort} className="p-4">{t('templateApproval.columns.decidedAt')}</SortableTh>
                </tr>
              </thead>
              <tbody className="divide-border-subtle divide-y">
                {sorted.rows.map((row) => (
                  <tr key={`${row.templateId}-${row.versionNo}`} className="data-row">
                    <td className="p-4">
                      <div className="font-semibold">{row.name}</div>
                      <div className="text-fg-muted">{row.code}</div>
                    </td>
                    <td className="num p-4">
                      {t('reviewChecklists.versionNo', {
                        version: row.versionNo,
                      })}{' '}
                      · {row.taxYear}
                    </td>
                    <td className="p-4">
                      {t(`templateApproval.status.${row.status}`)}
                    </td>
                    <td className="num p-4">{formatDate(row.decidedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
      {!id && !showApproved && queue.data && (
        <section className="paper divide-border-subtle mt-5 divide-y">
          {!queue.data.length && (
            <EmptyState appearance="accent" title={t('templateApproval.empty')} />
          )}
          {queue.data.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() =>
                setParams({
                  id: item.id,
                  ...(item.revision && { revision: item.revision }),
                })
              }
              className="data-row flex w-full flex-wrap justify-between gap-2 p-5 text-left"
            >
              <strong>
                {item.code} · {item.name}
              </strong>
              <span>
                {t('reviewChecklists.versionNo', {
                  version: item.latestVersionNo,
                })}{' '}
                →
              </span>
            </button>
          ))}
        </section>
      )}
      {id && template && version && revision && !stale && !detail.isError && (
        <>
          <SubmissionParts
            version={version}
            title={t('templateApproval.parts.approveTitle', {
              version: version.version,
            })}
          />
          <TemplateReview
            key={revision}
            template={template}
            version={version}
          />
          <section className="paper mt-4 space-y-4 p-5">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setPreview(true)}
            >
              {t('templateApproval.preview')}
            </button>
            <label className="block">
              {t('templateApproval.reason')}
              <textarea
                maxLength={1000}
                className="border-border-control rounded-control mt-2 block w-full border p-3"
                value={text}
                onChange={(e) => setReason({ revision, text: e.target.value })}
              />
            </label>
            <div className="flex flex-wrap justify-end gap-3">
              <button
                className="btn btn-secondary text-danger"
                type="button"
                disabled={decision.isPending || !text.trim()}
                onClick={() => decide('REJECT')}
              >
                {t('templateApproval.reject')}
              </button>
              <button
                className="btn btn-primary"
                type="button"
                disabled={decision.isPending || !!text.trim()}
                onClick={() => decide('APPROVE')}
              >
                {t('templateApproval.approve')}
              </button>
            </div>
          </section>
          {preview && (
            <TemplatePreview
              key={revision}
              template={template}
              version={version}
              onClose={() => setPreview(false)}
            />
          )}
        </>
      )}
      {toast && <Toast message={toast} onDone={() => setToast(null)} />}
    </AdminLayout>
  )
}
