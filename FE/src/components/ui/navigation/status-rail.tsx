import { cn } from '@/lib/utils'
import { X } from 'lucide-react'
import { useTranslation } from 'react-i18next'

/* SHFT §9 · Status Rail lớn (header hồ sơ) hoặc gọn (header công cụ) */
export interface StatusRailProps {
  steps: readonly string[]
  current: number // > steps.length - 1 = đã xong hết
  size?: 'lg' | 'sm'
  label?: string
  pulseCurrent?: boolean
  /** The flow ended at `current` without finishing: that step shows a stop mark, not progress */
  stopped?: boolean
}

export function StatusRail({
  steps,
  current,
  size = 'lg',
  label,
  pulseCurrent = false,
  stopped = false,
}: StatusRailProps) {
  const { t } = useTranslation('common')
  return (
    <ol className="rail w-full" aria-label={label ?? t('navigation.progress')}>
      {steps.map((label, i) => (
        <li
          key={label}
          aria-current={i === current ? 'step' : undefined}
          className="relative flex flex-1 flex-col items-center text-center"
        >
          {i < steps.length - 1 && (
            <span
              aria-hidden="true"
              className={cn(
                'rail-track absolute top-0 left-1/2 w-full',
                i < current && 'rail-track-done'
              )}
            />
          )}
          <span
            aria-hidden="true"
            className={cn(
              'rail-dot relative',
              i < current && 'rail-dot-done',
              i === current &&
                (stopped
                  ? 'border-fg-muted bg-fg-muted text-paper grid place-items-center'
                  : 'rail-dot-current')
            )}
          >
            {stopped && i === current && (
              <X size={10} strokeWidth={3} aria-hidden="true" />
            )}
            {pulseCurrent && i === current && (
              <span className="border-accent absolute -inset-2 rounded-full border-2 motion-safe:animate-[ping_2s_cubic-bezier(0,0,0.2,1)_infinite] motion-reduce:hidden" />
            )}
          </span>
          <span
            className={cn(
              'mt-2 px-1',
              size === 'sm' ? 'text-caption' : 'text-sm',
              i === current ? 'text-fg-strong font-semibold' : 'text-fg-muted'
            )}
          >
            {label}
          </span>
        </li>
      ))}
    </ol>
  )
}
