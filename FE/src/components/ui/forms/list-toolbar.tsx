import { useId, type ComponentPropsWithRef, type ReactNode } from 'react'
import { Search } from 'lucide-react'
import { cn } from '@/lib/utils'
import { CustomSelect, type CustomSelectProps } from './custom-select'
import { Combobox } from './combobox'
import { DatePicker } from './date-picker'

/** A list's search, filters and reset action, without an extra card around them. */
export function ListToolbar({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        'list-toolbar flex min-w-0 flex-wrap items-center gap-3',
        className
      )}
    >
      {children}
    </div>
  )
}

type ListSearchInputProps = Omit<
  ComponentPropsWithRef<'input'>,
  'type' | 'size'
> & {
  label?: string
  /** Layout of the entire search control; input styling stays shared. */
  className?: string
  inputClassName?: string
  endAction?: ReactNode
}

/** Preserve native input and composition events; each page owns its query and debounce. */
export function ListSearchInput({
  label,
  className,
  inputClassName,
  endAction,
  id,
  ...props
}: ListSearchInputProps) {
  const generatedId = useId()
  const inputId = id ?? generatedId
  return (
    <div className={cn('relative min-w-0 flex-1', className)}>
      <label htmlFor={inputId} className="sr-only">
        {label ?? props['aria-label'] ?? props.placeholder}
      </label>
      <Search
        size={18}
        aria-hidden="true"
        className="text-fg-muted pointer-events-none absolute top-1/2 left-3 -translate-y-1/2"
      />
      <input
        {...props}
        id={inputId}
        type="search"
        data-end-action={endAction ? 'true' : undefined}
        className={cn(
          'ui-search-input list-search-input',
          endAction && '[&::-webkit-search-cancel-button]:appearance-none',
          inputClassName
        )}
      />
      {endAction && (
        <div className="absolute inset-y-0 right-1 flex items-center">
          {endAction}
        </div>
      )}
    </div>
  )
}

type ListFilterProps<T extends string> = Omit<
  CustomSelectProps<T>,
  'triggerClassName' | 'menuClassName' | 'floating' | 'inlineMenu' | 'size'
>

/** Fixed list presentation; callers control layout, options and state, not the control's skin. */
export function ListFilter<T extends string>({
  className,
  ...props
}: ListFilterProps<T>) {
  return (
    <CustomSelect
      {...props}
      floating
      size="md"
      className={cn(
        'list-filter w-full sm:w-52 [&>span:first-child]:sr-only',
        className
      )}
      inlineMenu={false}
      triggerClassName="list-filter-trigger"
      menuClassName="list-filter-menu"
    />
  )
}

/** A searchable recipient/name filter; selection behavior stays with Combobox. */
export function ListCombobox({
  className,
  ...props
}: ComponentPropsWithRef<typeof Combobox>) {
  return (
    <div className="list-combobox min-w-0">
      <Combobox
        {...props}
        floating
        className={cn('list-filter-input', className)}
        menuClassName="list-filter-menu"
      />
    </div>
  )
}

/** Date ranges share the same visual control while keeping calendar validation. */
export function ListDateFilter(
  props: ComponentPropsWithRef<typeof DatePicker>
) {
  const now = new Date()
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  return (
    <div className="list-date-filter min-w-0">
      <DatePicker {...props} initialDate={props.initialDate ?? today} floating />
    </div>
  )
}

/** Numeric/text range filters without a search icon. */
export function ListFilterInput({
  className,
  ...props
}: ComponentPropsWithRef<'input'>) {
  return <input {...props} className={cn('list-filter-input', className)} />
}
