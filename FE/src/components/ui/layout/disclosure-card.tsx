import type { ReactNode } from 'react'
import { ChevronDown, type LucideIcon } from 'lucide-react'
import { HelpTip } from '@/components/ui/feedback/help-tip'

export function DisclosureCard({
  title,
  icon: Icon,
  help,
  expanded = false,
  embedded = false,
  children,
}: {
  title: string
  icon: LucideIcon
  help?: string
  expanded?: boolean
  embedded?: boolean
  children: ReactNode
}) {
  return (
    <details
      open={expanded}
      className={
        embedded ? 'motion-details' : 'motion-details paper shadow-none'
      }
    >
      <summary className="text-accent-text action-hover flex min-h-14 cursor-pointer list-none items-center gap-2.5 rounded-xl px-5 py-3 text-[1.0625rem] leading-snug font-semibold outline-none! focus-visible:bg-accent focus-visible:text-on-accent motion-safe:transition-colors md:px-6 [&::-webkit-details-marker]:hidden">
        <Icon size={18} className="shrink-0" aria-hidden />
        <span role="heading" aria-level={2}>
          {title}
        </span>
        {help && <HelpTip label={title}>{help}</HelpTip>}
        <ChevronDown
          size={18}
          aria-hidden
          className="motion-chevron ml-auto shrink-0 [details[open]>summary>&]:rotate-180"
        />
      </summary>
      <div className="space-y-4 px-5 pb-5 md:px-6 md:pb-6">{children}</div>
    </details>
  )
}
