import type { ReactNode } from 'react'
import { CircleAlert, Inbox } from 'lucide-react'
import { cn } from '@/lib/utils'

interface EmptyStateProps {
  /** Opt-in brand styling for knowledge administration surfaces. */
  appearance?: 'default' | 'accent'
  title: string
  children?: ReactNode
  actions?: ReactNode
  /** 'error' marks a failed load: alert icon, danger colour and role="alert". */
  tone?: 'empty' | 'error'
  /** Replaces the default icon of the tone; render it with aria-hidden. */
  icon?: ReactNode
}

export function EmptyState({
  appearance = 'default',
  title,
  children,
  actions,
  tone = 'empty',
  icon,
}: EmptyStateProps) {
  const isError = tone === 'error'
  return (
    <div
      // status: a filter that empties the list is read out, not only shown
      role={isError ? 'alert' : 'status'}
      className={cn(
        'mx-auto flex flex-col items-center gap-4 px-4 py-8 text-center',
        appearance === 'accent' ? 'max-w-none' : 'max-w-lg'
      )}
    >
      {icon ??
        (isError ? (
          <CircleAlert size={28} className="text-danger" aria-hidden="true" />
        ) : (
          <Inbox
            size={28}
            className={
              appearance === 'accent' ? 'text-accent-text' : 'text-fg-muted'
            }
            aria-hidden="true"
          />
        ))}
      <p
        className={cn(
          'text-base font-semibold',
          isError
            ? 'text-danger'
            : appearance === 'accent'
              ? 'text-accent-text'
              : 'text-fg-strong'
        )}
      >
        {title}
      </p>
      {children && (
        <div className="text-fg text-sm break-words">{children}</div>
      )}
      {actions && (
        <div
          className={cn(
            'flex flex-wrap justify-center gap-2',
            appearance === 'accent' &&
              '[&_.btn-secondary]:bg-accent [&_.btn-secondary]:text-on-accent [&_.btn-secondary:hover]:bg-[var(--ui-accent-hover)] [&_.btn-secondary]:border-transparent'
          )}
        >
          {actions}
        </div>
      )}
    </div>
  )
}
