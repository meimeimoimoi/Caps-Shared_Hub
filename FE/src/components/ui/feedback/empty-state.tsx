import { createContext, useContext, type ReactNode } from 'react'
import { CircleAlert, Inbox, RefreshCw } from 'lucide-react'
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

const AdminSurface = createContext(false)

export function AdminEmptyStates({ children }: { children: ReactNode }) {
  return <AdminSurface.Provider value={true}>{children}</AdminSurface.Provider>
}

export function EmptyState({
  appearance: requestedAppearance,
  title,
  children,
  actions,
  tone = 'empty',
  icon,
}: EmptyStateProps) {
  const isError = tone === 'error'
  const admin = useContext(AdminSurface)
  const AdminIcon = isError ? CircleAlert : Inbox
  const appearance = requestedAppearance ?? (admin ? 'accent' : 'default')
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
        (admin ? (
          <span className="rounded-surface bg-accent-soft text-accent-text inline-flex size-12 items-center justify-center">
            <AdminIcon size={23} strokeWidth={1.75} aria-hidden />
          </span>
        ) : isError ? (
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
          isError && !admin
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

export function AdminLoadError({ title, retry, busy }: {
  title: string
  retry: () => void
  busy: boolean
}) {
  return (
    <EmptyState
      appearance="accent"
      tone="error"
      title={title}
      actions={
        <button type="button" className="btn btn-press btn-primary" disabled={busy} onClick={retry}>
          <RefreshCw size={16} aria-hidden className={busy ? 'animate-spin motion-reduce:animate-none' : ''} />
          {busy ? 'Đang tải…' : 'Thử lại'}
        </button>
      }
    />
  )
}
