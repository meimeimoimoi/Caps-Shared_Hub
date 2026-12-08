import { TriangleAlert } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { StatusMeta, Tone } from '@/lib/constants'

const toneClass: Record<Exclude<Tone, 'plain'>, string> = {
  info: 'bg-info-soft text-info border-transparent',
  neutral: 'bg-sunken text-fg border-border',
  accent: 'bg-accent-soft text-accent-text border-transparent',
  warning: 'bg-warning-soft text-warning border-transparent',
  success: 'bg-success-soft text-success border-transparent',
  danger: 'bg-danger-soft text-danger border-transparent',
}

const solidToneClass: Record<Exclude<Tone, 'plain'>, string> = {
  info: 'bg-info text-paper border-transparent',
  neutral: 'bg-fg-muted text-paper border-transparent',
  accent: 'bg-accent text-on-accent border-transparent',
  warning: 'bg-warning text-paper border-transparent',
  success: 'bg-success text-paper border-transparent',
  danger: 'bg-danger text-paper border-transparent',
}

/** Plain statuses use muted text; other tones share the semantic badge palette. */
export function StatusBadge({
  status,
  className,
  showIndicator = true,
  variant = 'soft',
}: {
  status: StatusMeta
  className?: string
  variant?: 'soft' | 'solid'
  showIndicator?: boolean
}) {
  if (status.tone === 'plain')
    return <span className="text-fg-muted">{status.label}</span>

  return (
    <span
      className={cn(
        'rounded-surface inline-flex items-center gap-1.5 border px-2 py-0.5 text-sm whitespace-nowrap',
        variant === 'solid'
          ? solidToneClass[status.tone]
          : toneClass[status.tone],
        className
      )}
    >
      {showIndicator &&
        (status.tone === 'warning' ? (
          <TriangleAlert size={13} aria-hidden="true" />
        ) : (
          <span
            aria-hidden="true"
            className="size-1.5 rounded-full bg-current"
          />
        ))}
      {status.label}
    </span>
  )
}
