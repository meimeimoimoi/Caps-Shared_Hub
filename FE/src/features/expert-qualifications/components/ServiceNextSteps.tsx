import { useTranslation } from 'react-i18next'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { useExpertContext } from '@/features/expert-context'
import { ApprovedSetup } from '@/features/expert-registration/components/ApprovedSetup'

/** After approval: the three steps to the Marketplace (BR-M01), each marked done from the portal context */
export function ServiceNextSteps({ serviceCode }: { serviceCode: string }) {
  const { t } = useTranslation('expert')
  const context = useExpertContext()

  return (
    <section className="mt-6 rounded-2xl border border-[var(--ep-border)] bg-[var(--ep-surface)] p-5">
      <div className="flex items-center gap-1.5">
        <h2 className="font-semibold text-[var(--ep-ink)]">{t('qualifications.nextSteps.title')}</h2>
        <HelpTip label={t('qualifications.nextSteps.title')}>{t('qualifications.nextSteps.help')}</HelpTip>
      </div>
      {context.isError && <button type="button" className="btn btn-outline mt-3" disabled={context.isFetching} onClick={() => void context.refetch()}>{t('refresh')}</button>}
      <ApprovedSetup setup={{ serviceCode, context: context.data, loading: context.isPending, failed: context.isError }} />
    </section>
  )
}
