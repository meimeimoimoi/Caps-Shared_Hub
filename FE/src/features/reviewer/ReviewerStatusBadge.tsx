import { useTranslation } from 'react-i18next'
import { APPLICATION_STATUS, QUALIFICATION_STATUS, type StatusMeta, type Tone } from '@/lib/constants'
import { StatusBadge } from '@/components/ui/display/status-badge'

const tones: Record<string, Tone> = {
  SUBMITTED: 'info',
  ELIGIBLE: 'info',
  PENDING_FINAL_APPROVAL: 'warning',
}

/** One status palette across Reviewer queues, assessments and audit history. */
export function ReviewerStatusBadge({ code, gate, fallback, className }: {
  code: string
  gate: string
  fallback?: StatusMeta
  className?: string
}) {
  const { t } = useTranslation('reviewer')
  const catalog: Record<string, StatusMeta> = gate === 'GATE_1' ? APPLICATION_STATUS : QUALIFICATION_STATUS
  const status = catalog[code] ?? fallback
  const label = code === 'APPROVED_FOR_SERVICE' ? t('approvedStatus') : status?.label ?? code
  return <span title={status?.label ?? label} className="inline-flex max-w-full"><StatusBadge status={{ label, tone: tones[code] ?? status?.tone ?? 'neutral' }} showIndicator={false} className={`shrink-0 rounded-md px-2.5 py-1 text-xs font-medium leading-5 whitespace-nowrap ${className ?? ''}`} /></span>
}
