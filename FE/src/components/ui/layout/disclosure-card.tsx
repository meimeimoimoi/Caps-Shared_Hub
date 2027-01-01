import type { ReactNode } from 'react'
import { ChevronDown, type LucideIcon } from 'lucide-react'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { cn } from '@/lib/utils'

export function DisclosureCard({
  title,
  count,
  icon: Icon,
  help,
  expanded = false,
  embedded = false,
  neutral = false,
  children,
}: {
  title: string
  count?: number
  icon: LucideIcon
  help?: string
  expanded?: boolean
  embedded?: boolean
  neutral?: boolean
  children: ReactNode
}) {
  return (
    <details
      open={expanded}
      className={
        embedded ? 'motion-details' : 'motion-details paper shadow-none'
      }
    >
      <summary className={cn(
        'flex min-h-14 cursor-pointer list-none items-center rounded-xl px-5 leading-snug font-semibold outline-none! motion-safe:transition-colors [&::-webkit-details-marker]:hidden',
        neutral
          ? 'text-fg-strong focus-visible:bg-sunken gap-2 py-4 text-lg focus-visible:underline'
          : 'text-accent-text gap-2.5 py-3 text-[1.0625rem] focus-visible:bg-accent focus-visible:text-on-accent md:px-6'
      )}>
        <Icon size={neutral ? 19 : 18} className={cn('shrink-0', neutral && 'text-accent-text')} aria-hidden />
        <span role="heading" aria-level={2} className="min-w-0">
          {title}
        </span>
        {count !== undefined && (
          <span className="bg-sunken text-fg inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full px-2 text-sm font-semibold tabular-nums">
            {count}
          </span>
        )}
        {help && <HelpTip label={title}>{help}</HelpTip>}
        <ChevronDown
          size={18}
          aria-hidden
          className={cn('motion-chevron ml-auto shrink-0 [details[open]>summary>&]:rotate-180', neutral && 'text-fg-muted')}
        />
      </summary>
      <div className={cn('space-y-4 px-5 pb-5', neutral ? 'pt-1' : 'md:px-6 md:pb-6')}>{children}</div>
    </details>
  )
}
