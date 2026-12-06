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

/** Plain statuses use muted text; other tones share the semantic badge palette. */
export function StatusBadge({
  status,
  className,
}: {
  status: StatusMeta
  className?: string
}) {
  if (status.tone === 'plain')
    return <span className="text-fg-muted">{status.label}</span>

  return (
    <span
      className={cn(
        'rounded-surface inline-flex items-center gap-1.5 border px-2 py-0.5 text-sm whitespace-nowrap',
        toneClass[status.tone],
        className
      )}
    >
      {status.tone === 'warning' ? (
        <TriangleAlert size={13} aria-hidden="true" />
      ) : (
        <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      )}
      {status.label}
    </span>
  )
}
