import { useLayoutEffect, useRef, useState, type ComponentProps } from 'react'
import { Link } from 'react-router-dom'
import { Eye, LoaderCircle, type LucideIcon } from 'lucide-react'

type RowActionProps = {
  label: string
  hint?: string
  icon?: LucideIcon
  busy?: boolean
  'aria-label'?: string
  'aria-haspopup'?: ComponentProps<'button'>['aria-haspopup']
} & (
  | Pick<ComponentProps<typeof Link>, 'to' | 'state' | 'onClick'>
  | Pick<ComponentProps<'button'>, 'disabled' | 'onClick'>
)

export function RowAction({
  label,
  hint,
  icon: Icon = Eye,
  busy,
  'aria-label': accessibleName = label,
  ...props
}: RowActionProps) {
  const anchor = useRef<HTMLSpanElement>(null)
  const tooltip = useRef<HTMLSpanElement>(null)
  const [visible, setVisible] = useState(false)

  useLayoutEffect(() => {
    const tip = tooltip.current
    const target = anchor.current
    if (!visible || !tip || !target) return

    // A top-layer tooltip escapes the table's horizontal scroll container.
    if (!tip.matches(':popover-open')) tip.showPopover()
    const rect = target.getBoundingClientRect()
    const margin = 8
    const left = rect.left + (rect.width - tip.offsetWidth) / 2
    const above = rect.top - tip.offsetHeight - margin
    tip.style.left = `${Math.max(margin, Math.min(left, window.innerWidth - tip.offsetWidth - margin))}px`
    tip.style.top = `${above >= margin ? above : rect.bottom + margin}px`

    const close = () => setVisible(false)
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    document.addEventListener('keydown', escape)
    document.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('keydown', escape)
      document.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [visible, hint, label])

  const className =
    'action-hover text-fg focus-visible:bg-accent focus-visible:text-on-accent focus-visible:outline-accent inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-lg no-underline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50 motion-safe:transition-colors'
  const icon = busy ? (
    <LoaderCircle size={18} aria-hidden="true" className="motion-safe:animate-spin" />
  ) : (
    <Icon size={18} aria-hidden="true" />
  )

  return (
    <span
      ref={anchor}
      className="inline-flex shrink-0 align-middle"
      onPointerEnter={(event) => {
        if (event.pointerType !== 'touch') setVisible(true)
      }}
      onPointerLeave={() => setVisible(false)}
      onPointerDown={() => setVisible(false)}
      onFocus={(event) => {
        if (event.target.matches(':focus-visible')) setVisible(true)
      }}
      onBlur={() => setVisible(false)}
    >
      {'to' in props ? (
        <Link aria-label={accessibleName} {...props} className={className}>
          {icon}
        </Link>
      ) : (
        <button type="button" aria-label={accessibleName} aria-description={hint} {...props} aria-busy={busy} className={className}>
          {icon}
        </button>
      )}
      {visible && (
        <span
          ref={tooltip}
          popover="manual"
          role="tooltip"
          className="pointer-events-none fixed inset-auto m-0 max-w-[min(18rem,calc(100vw-1rem))] rounded-2xl border-0 bg-zinc-900 px-3 py-1.5 text-center text-xs leading-5 font-medium whitespace-normal text-white shadow-sm"
        >
          {hint || label}
        </span>
      )}
    </span>
  )
}
