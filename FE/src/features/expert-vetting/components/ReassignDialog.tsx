import { RequiredMark } from '@/components/ui/forms/required-mark'
import { ArrowRight, LoaderCircle, RefreshCw, UserRound } from 'lucide-react'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Modal } from '@/components/ui/feedback/modal'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { getKnownReviewers } from '../api/assignmentApi'
import { adminKeys } from '../api/queryKeys'

const MAX_REASON = 1000

/** System Admin hands a review to another reviewer; a reason is required and kept in the claim history */
export function ReassignDialog({
  expertName,
  currentHolderId,
  submitting,
  onCancel,
  onConfirm,
}: {
  expertName: string
  currentHolderId: string | null
  submitting: boolean
  onCancel: () => void
  onConfirm: (reviewerUserId: string, reason: string) => void
}) {
  const { t } = useTranslation(['admin', 'common'])
  const reviewers = useQuery({
    queryKey: adminKeys.reviewers(),
    queryFn: ({ signal }) => getKnownReviewers(signal),
  })
  const [reviewerId, setReviewerId] = useState('')
  const [reason, setReason] = useState('')
  const options = (reviewers.data ?? []).filter(
    (r) => r.userId !== currentHolderId
  )
  const ready =
    options.some((option) => option.userId === reviewerId) &&
    !!reason.trim() &&
    !submitting &&
    !reviewers.isError

  return (
    <Modal
      title={t('admin:assignments.dialog.shortTitle')}
      titleAddon={
        <HelpTip label={t('admin:assignments.dialog.shortTitle')}>
          {t('admin:assignments.help')}
        </HelpTip>
      }
      onClose={onCancel}
      preventClose={submitting}
      onSubmit={() => ready && onConfirm(reviewerId, reason.trim())}
      footer={
        <>
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            className="btn btn-press btn-secondary"
          >
            {t('common:actions.cancel')}
          </button>
          <button
            type="submit"
            disabled={!ready}
            aria-busy={submitting}
            className="btn btn-press btn-primary"
          >
            {submitting ? (
              <LoaderCircle
                size={16}
                className="animate-spin"
                aria-hidden="true"
              />
            ) : (
              <ArrowRight size={16} aria-hidden="true" />
            )}
            {t(
              submitting
                ? 'admin:assignments.dialog.submitting'
                : 'admin:assignments.dialog.confirm'
            )}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="bg-sunken/60 flex items-center gap-3 rounded-lg px-4 py-3">
          <UserRound
            size={18}
            aria-hidden="true"
            className="text-accent-text shrink-0"
          />
          <span className="text-fg-strong min-w-0 text-sm font-semibold break-words">
            {expertName}
          </span>
        </div>
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-semibold">
              {t('admin:assignments.dialog.reviewer')}
            </span>
            <HelpTip label={t('admin:assignments.dialog.reviewer')}>
              {t('admin:assignments.dialog.reviewerHelp')}
            </HelpTip>
          </div>
          <CustomSelect
            label={t('admin:assignments.dialog.reviewer')}
            value={reviewerId}
            onChange={setReviewerId}
            placeholder={
              reviewers.isLoading
                ? t('common:loading')
                : t('admin:assignments.dialog.choose')
            }
            options={options.map((reviewer) => ({
              value: reviewer.userId,
              label:
                reviewer.email ??
                t('admin:assignments.dialog.reviewerFallback'),
            }))}
            disabled={
              submitting ||
              reviewers.isFetching ||
              reviewers.isError ||
              options.length === 0
            }
            className="[&>span]:sr-only"
            triggerClassName="border-border-subtle focus-visible:!outline-none focus-visible:!border-fg-muted"
            floating
          />
          {reviewers.isError ? (
            <div
              role="alert"
              className="bg-danger-soft text-danger flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm"
            >
              <span>{t('admin:assignments.dialog.loadFailed')}</span>
              <button
                type="button"
                onClick={() => void reviewers.refetch()}
                disabled={reviewers.isFetching}
                className="inline-flex min-h-9 items-center gap-1.5 font-semibold underline underline-offset-4"
              >
                <RefreshCw size={14} aria-hidden="true" />
                {t('common:actions.retry')}
              </button>
            </div>
          ) : !reviewers.isLoading && options.length === 0 ? (
            <p role="status" className="text-fg-muted text-sm">
              {t('admin:assignments.dialog.noReviewers')}
            </p>
          ) : null}
        </div>
        <label className="flex flex-col gap-2 text-sm font-semibold">
          <span>{t('admin:assignments.dialog.reason')}<RequiredMark /></span>
          <textarea
            rows={4}
            disabled={submitting}
            required
            maxLength={MAX_REASON}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t('admin:assignments.dialog.reasonPlaceholder')}
            className="border-border-control focus:border-fg-muted rounded-control bg-paper min-h-28 resize-none border px-3 py-3 text-sm font-normal outline-none disabled:opacity-60"
          />
          <span className="num text-fg-muted text-right text-xs font-normal">
            {reason.length}/{MAX_REASON}
          </span>
        </label>
      </div>
    </Modal>
  )
}
