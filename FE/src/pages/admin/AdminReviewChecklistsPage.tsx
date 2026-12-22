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
import { useTemplateApprovals } from '@/features/review-checklists/hooks/useReviewChecklists'

export default function AdminReviewChecklistsPage() {
  const nav = useAdminNav()
  const { t } = useTranslation('admin')
  const [params, setParams] = useSearchParams()
  const id = params.get('id') ?? ''
  const { queue, detail, decision } = useTemplateApprovals(id)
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
          setToast(errorToast(e.message))
          void detail.refetch()
        },
      }
    )
  }
  const query = id ? detail : queue
  return (
    <AdminLayout
      {...nav}
      section="reviewChecklists"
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
      {!id && queue.data && (
        <section className="paper divide-border-subtle mt-5 divide-y">
          {!queue.data.length && (
            <p className="p-5">{t('templateApproval.empty')}</p>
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
              className="hover:bg-sunken flex w-full flex-wrap justify-between gap-2 p-5 text-left"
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
