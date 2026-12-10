import { useId, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'

/** Shared case disclosure keeps its contents mounted during both motion phases. */
export function CaseDisclosure({ title, children, id, className, defaultOpen = false }: {
  title: ReactNode
  children: ReactNode
  id?: string
  className?: string
  defaultOpen?: boolean
}) {
  const contentId = useId()
  const [open, setOpen] = useState(defaultOpen)
  return (
    <section id={id} data-case-disclosure className={cn('paper scroll-mt-24 p-5', className)}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={() => setOpen((value) => !value)}
        className="text-fg-strong hover:text-accent-text flex min-h-8 w-full items-center justify-between gap-3 rounded-lg border-0 bg-transparent text-left font-sans text-base font-semibold focus-visible:!outline-none focus-visible:!shadow-none focus-visible:bg-accent-soft"
      >
        {title}
        <ChevronDown size={18} aria-hidden="true" className={cn('text-accent-text shrink-0 transition-transform duration-300 motion-reduce:transition-none', open && 'rotate-180')} />
      </button>
      <div id={contentId} inert={!open} className={cn('grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none', open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0')}>
        <div className="min-h-0 overflow-hidden">{children}</div>
      </div>
    </section>
  )
}
