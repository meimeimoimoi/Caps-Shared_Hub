import { useId, type ReactNode } from 'react'
import {
  ArrowDown,
  CircleAlert,
  Info,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { cn } from '@/lib/utils'

/** Shared state card for client and expert case detail pages. */
export function CaseStatusCard({
  title,
  headingId = 'case-next',
  anchor,
  help,
  who,
  icon,
  expired = false,
  children,
}: {
  title: string
  anchor?: string
  headingId?: string
  help?: ReactNode
  who?: string
  icon?: ReactNode
  expired?: boolean
  children: ReactNode
}) {
  return (
    <section
      id={anchor}
      className="paper border-border-subtle min-w-0 scroll-mt-24 rounded-xl border p-5 shadow-none md:p-6"
      aria-labelledby={headingId}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <h2
            id={headingId}
            className="text-fg-strong max-w-[40ch] font-sans text-xl leading-snug font-semibold"
          >
            {title}
          </h2>
          {help && <HelpTip label={title}>{help}</HelpTip>}
        </div>
        {who && (
          <span
            className={cn(
              'inline-flex shrink-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-xs font-semibold',
              expired
                ? 'bg-warning-soft text-warning'
                : 'bg-accent-soft text-accent-text'
            )}
          >
            {icon}
            {who}
          </span>
        )}
      </div>
      <div className="mt-5 space-y-5">{children}</div>
    </section>
  )
}

/** The same primary-content/deadline proportions in every actionable state. */
export function CaseStatusLayout({
  children,
  aside,
}: {
  children: ReactNode
  aside?: ReactNode
}) {
  return (
    <div
      className={cn(
        'grid min-w-0 items-stretch gap-5',
        aside && 'sm:grid-cols-[minmax(0,1fr)_14rem]'
      )}
    >
      <div className="min-w-0">{children}</div>
      {aside}
    </div>
  )
}

const noticeTones = {
  info: 'bg-info-soft text-info',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
} as const

export function CaseStatusNotice({
  children,
  tone = 'info',
}: {
  children: ReactNode
  tone?: keyof typeof noticeTones
}) {
  const Icon = {
    info: Info,
    success: ShieldCheck,
    warning: TriangleAlert,
    danger: CircleAlert,
  }[tone]
  return (
    <div
      className={cn(
        'flex items-start gap-2 rounded-lg p-3 text-sm leading-relaxed',
        noticeTones[tone]
      )}
    >
      <Icon size={18} aria-hidden="true" className="mt-0.5 shrink-0" />
      <div className="min-w-0 break-words">{children}</div>
    </div>
  )
}

export function CaseStatusActions({ children }: { children: ReactNode }) {
  return (
    <div className="border-border-subtle flex flex-wrap items-center justify-end gap-3 border-t pt-4 [&>.btn]:max-sm:w-full">
      {children}
    </div>
  )
}

/** Links reveal their section before the browser scrolls to an otherwise collapsed target. */
export function CaseReviewLinks({
  links,
}: {
  links: readonly { target: string; label: string }[]
}) {
  const id = useId()
  return (
    <div className="border-border-subtle flex h-full flex-col justify-center gap-1 rounded-lg border p-3">
      {links.map(({ target, label }, index) => (
        <a
          key={`${id}-${target}`}
          href={target}
          onClick={() => {
            let element: HTMLElement | null = document.getElementById(
              target.replace(/^#/, '')
            )
            while (element) {
              if (element instanceof HTMLDetailsElement) element.open = true
              if (element.hasAttribute('data-case-disclosure')) {
                element.querySelector<HTMLButtonElement>(':scope > button[aria-expanded="false"]')?.click()
              }
              element = element.parentElement
            }
          }}
          className="text-fg-strong hover:bg-sunken focus-visible:outline-accent flex min-h-11 items-center gap-3 rounded-lg px-2 py-2 text-sm font-medium focus-visible:outline-2"
        >
          <span className="bg-accent-soft text-accent-text grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold">
            {index + 1}
          </span>
          <span className="min-w-0 flex-1">{label}</span>
          <ArrowDown
            size={16}
            aria-hidden="true"
            className="text-accent-text shrink-0"
          />
        </a>
      ))}
    </div>
  )
}
