import { useTranslation } from 'react-i18next'
import { PageHeader } from '@/components/ui/layout/page-header'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { formatDate } from '@/lib/utils'
import type { StatusMeta } from '@/lib/constants'
import type { Gate } from '.'

/** Shared identity and stage for the two reviewer assessments. */
export function ReviewerAssessmentHeader({ name, gate, status, submittedAt, years, role }: {
  name: string
  gate: Gate
  status: StatusMeta
  submittedAt: string
  years: number
  role?: string
}) {
  const { t } = useTranslation('reviewer')
  return (
    <div className="space-y-4 [&_h1]:font-sans [&_h1]:text-[28px]!">
      <PageHeader title={name} help={t(gate === 'GATE_1' ? 'gate1Intro' : 'gate2Intro')}
        badge={<StatusBadge status={status} className="text-xs" />}
      />
      <dl className="text-fg-muted flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <div className="flex items-center gap-2"><dt className="sr-only">{t('gateFilter')}</dt><dd className="bg-accent-soft text-accent-text rounded-md px-2.5 py-1 font-medium">{t(gate === 'GATE_1' ? 'gate1' : 'gate2')}</dd></div>
        <div className="flex items-center gap-2"><dt>{t('submitted')}</dt><dd className="text-fg-strong tabular-nums">{formatDate(submittedAt)}</dd></div>
        <div><dt className="sr-only">{t('experience')}</dt><dd>{t('yearsExperience', { count: years })}</dd></div>
        {role && <div><dt className="sr-only">{t('professionalRole')}</dt><dd>{role}</dd></div>}
      </dl>
    </div>
  )
}
