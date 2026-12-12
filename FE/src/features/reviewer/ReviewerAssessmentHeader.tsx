import { useTranslation } from 'react-i18next'
import { BriefcaseBusiness, CalendarDays } from 'lucide-react'
import { PageHeader } from '@/components/ui/layout/page-header'
import { ReviewerStatusBadge } from './ReviewerStatusBadge'
import { formatDate } from '@/lib/utils'
import type { StatusMeta } from '@/lib/constants'
import type { Gate } from '.'

/** Shared identity and stage for the two reviewer assessments. */
export function ReviewerAssessmentHeader({ name, gate, status, statusCode, submittedAt, years, role }: {
  name: string
  gate: Gate
  status: StatusMeta
  statusCode: string
  submittedAt: string
  years: number
  role?: string
}) {
  const { t } = useTranslation('reviewer')
  return (
    <div className="space-y-3 [&_h1]:!m-0 [&_h1]:font-sans [&_h1]:text-[28px]! [&_h1]:!leading-tight">
      <PageHeader title={name} help={t(gate === 'GATE_1' ? 'gate1Intro' : 'gate2Intro')}
        badge={<ReviewerStatusBadge code={statusCode} gate={gate} fallback={status} className="ml-1" />}
      />
      <dl className="!m-0 text-fg-muted flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px]">
        <div className="flex items-center gap-2"><CalendarDays size={15} aria-hidden="true" /><dt>{t('submitted')}</dt><dd className="!m-0 text-fg-strong tabular-nums">{formatDate(submittedAt)}</dd></div>
        <div className="flex items-center gap-2"><BriefcaseBusiness size={15} aria-hidden="true" /><dt className="sr-only">{t('experience')}</dt><dd className="!m-0">{t('yearsExperience', { count: years })}</dd></div>
        {role && <div><dt className="sr-only">{t('professionalRole')}</dt><dd className="!m-0">{role}</dd></div>}
      </dl>
    </div>
  )
}
