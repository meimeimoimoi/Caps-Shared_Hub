import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronDown } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'
import { useMotion } from '@/components/ui/motion'
import { usePopupPresence } from '@/components/ui/motion/use-popup-presence'
import { useFloatingControl } from '@/hooks/useFloatingControl'
import type { SelectOption } from './custom-select'

export interface MultiSelectOption<T extends string = string> extends SelectOption<T> {
  required?: boolean
  disabled?: boolean
}

export interface CustomMultiSelectProps<T extends string = string> {
  id?: string
  value: readonly T[]
  onChange: (value: T[]) => void
  options: readonly MultiSelectOption<T>[]
  label: string
  placeholder?: string
  requiredLabel?: string
  name?: string
  disabled?: boolean
  error?: string
  describedBy?: string
  required?: boolean
  floating?: boolean
  className?: string
  triggerClassName?: string
  menuClassName?: string
}

/** Controlled multi-select. Required options remain selected; the caller owns validation and saved values. */
export function CustomMultiSelect<T extends string>({ id: suppliedId, value, onChange, options, label, placeholder, requiredLabel, name, disabled = false, error, describedBy, required, floating = true, className, triggerClassName, menuClassName }: CustomMultiSelectProps<T>) {
  const { t } = useTranslation('common')
  const generatedId = useId()
  const id = suppliedId ?? generatedId
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const present = usePopupPresence(open)
  const menu = useMotion<HTMLUListElement>({ preset: 'popover', disabled: !open, replayKey: open ? 1 : 0 })
  useFloatingControl(trigger, menu, present, floating, true)
  const search = useRef({ text: '', at: 0 })
  const summary = options.filter(option => value.includes(option.value)).map(option => option.label).join(', ')
  const choose = (index: number) => {
    const option = options[index]
    if (trigger.current?.matches(':disabled') || !option || (option.required && value.includes(option.value)) || option.disabled || disabled) return
    onChange(value.includes(option.value) ? value.filter(item => item !== option.value) : [...value, option.value])
  }
  useEffect(() => {
    if (!open) return
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [open])
  useEffect(() => {
    if (!open) return
    const list = menu.current
    const option = list?.children[active] as HTMLElement | undefined
    if (!list || !option) return
    if (option.offsetTop < list.scrollTop) list.scrollTop = option.offsetTop
    else if (option.offsetTop + option.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = option.offsetTop + option.offsetHeight - list.clientHeight
  }, [open, active, menu])
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled || !options.length) return
    if (event.key === 'Tab') { setOpen(false); return }
    if (event.key === 'Escape') { if (open) { event.preventDefault(); event.stopPropagation() }; setOpen(false); return }
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault()
      setOpen(true)
      setActive(current => event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : !open ? Math.max(0, options.findIndex(option => value.includes(option.value))) : (current + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length)
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      if (open) choose(active)
      else setOpen(true)
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault()
      const now = Date.now()
      const text = (now - search.current.at < 700 ? search.current.text : '') + event.key.toLocaleLowerCase()
      search.current = { text, at: now }
      const match = options.findIndex(option => option.label.toLocaleLowerCase().startsWith(text))
      if (match >= 0) { setActive(match); setOpen(true) }
    }
  }
  return <div ref={root} className={cn('relative text-text-strong', open && 'z-50', className)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false) }}>
    <button ref={trigger} id={id} type="button" role="combobox" aria-label={label} aria-haspopup="listbox" aria-expanded={open} aria-controls={`${id}-list`} aria-activedescendant={open ? `${id}-option-${active}` : undefined} aria-required={required || undefined} aria-invalid={!!error || undefined} aria-describedby={describedBy ?? (error ? `${id}-error` : undefined)} disabled={disabled || !options.length} onKeyDown={onKeyDown} onClick={() => { setActive(Math.max(0, options.findIndex(option => value.includes(option.value)))); setOpen(current => !current) }} className={cn('motion-interactive flex min-h-11 w-full items-center justify-between gap-3 rounded-lg border border-border-control bg-surface px-3 py-2 text-left text-text-strong focus-visible:!outline-none focus-visible:border-text-muted disabled:cursor-not-allowed disabled:opacity-55', triggerClassName)}>
      <span className="min-w-0 flex-1 truncate" title={summary}>{summary || placeholder || t('select.placeholder')}</span>
      <ChevronDown size={18} aria-hidden="true" className={cn('shrink-0 text-text-muted transition-transform duration-[var(--motion-feedback)] motion-reduce:transition-none', open && 'rotate-180')} />
    </button>
    {error && !describedBy && <p id={`${id}-error`} role="alert" className="mt-1 text-sm text-danger">{error}</p>}
    {name && value.map(item => <input key={item} type="hidden" name={name} value={item} disabled={disabled} />)}
    {present && <ul ref={menu} id={`${id}-list`} popover={floating ? 'manual' : undefined} data-popup-open={open} inert={!open} aria-hidden={!open} role="listbox" aria-label={label} aria-multiselectable="true" onMouseDown={event => event.preventDefault()} className={cn('custom-select-menu hide-scrollbar max-h-72 overflow-y-auto overscroll-contain rounded-lg border border-border-control bg-surface p-1 text-text-strong shadow-overlay', !floating && 'absolute inset-x-0 z-20 mt-2', menuClassName)}>
      {options.map((option, index) => <li key={option.value} id={`${id}-option-${index}`} role="option" aria-selected={value.includes(option.value)} aria-disabled={option.disabled || (option.required && value.includes(option.value)) || undefined} onPointerMove={() => setActive(index)} onClick={() => { setActive(index); choose(index) }} className={cn('flex min-h-11 items-center gap-3 rounded-md px-3 py-2.5 text-sm', option.disabled ? 'cursor-not-allowed opacity-55' : option.required ? 'cursor-default' : 'cursor-pointer', active === index && 'bg-surface-muted', option.required && 'bg-accent-soft')}>
        <input type="checkbox" className="app-custom-checkbox pointer-events-none shrink-0" checked={value.includes(option.value)} readOnly tabIndex={-1} aria-hidden="true" />
        <span className="min-w-0 flex-1">{option.label}</span>
        {option.required && <span className="shrink-0 text-xs font-semibold text-accent-text">{requiredLabel ?? t('select.required')}</span>}
      </li>)}
    </ul>}
  </div>
}
