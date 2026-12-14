import { useTranslation } from 'react-i18next'
import { Modal } from '@/components/ui/feedback/modal'
import { useUnsavedInput } from '@/features/drafting/hooks/useUnsavedInput'

/** Results are only sent with the decision: ask before leaving the page drops them */
export function LeaveReviewGuard({ dirty }: { dirty: boolean }) {
  const { t } = useTranslation('reviewer')
  const { blocker } = useUnsavedInput(dirty)
  if (blocker.state !== 'blocked') return null
  return (
    <Modal
      title={t('discardTitle')}
      description={t('discardBody')}
      closeLabel={t('stay')}
      onClose={() => blocker.reset()}
      footer={
        <>
          <button type="button" onClick={() => blocker.reset()} className="btn btn-press btn-secondary">
            {t('stay')}
          </button>
          <button type="button" onClick={() => blocker.proceed()} className="btn btn-press btn-danger">
            {t('leave')}
          </button>
        </>
      }
    />
  )
}
