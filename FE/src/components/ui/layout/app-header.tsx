import {
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ComponentProps,
  type ReactNode,
  type Ref,
} from 'react'
import { ArrowUpRight, Menu, Search, X } from 'lucide-react'
import { cn, foldVietnamese } from '@/lib/utils'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/hooks/useTheme'
import { AppAccountMenu } from './app-account-menu'
import { NotificationBell, type ShellNotification } from './notification-bell'
import { useNavigate } from 'react-router-dom'

interface AppHeaderProps {
  context: ReactNode
  account: Omit<
    ComponentProps<typeof AppAccountMenu>,
    'isDark' | 'onToggleTheme'
  >
  notifications?: ShellNotification[]
  /** Server-backed read state for the bell (see NotificationBell) */
  onMarkNotificationsRead?: (ids: string[]) => void
  onMarkAllNotificationsRead?: () => void
  onOpenNavigation?: () => void
  navigationButtonRef?: Ref<HTMLButtonElement>
  navigationButtonClassName?: string
  className?: string
  search?: { value: string; onChange: (value: string) => void; label: string }
  searchLinks?: { label: string; to: string }[]
}

/** One app bar for every workspace; layouts supply only their data and navigation. */
export function AppHeader({
  context,
  account,
  notifications = [],
  onMarkNotificationsRead,
  onMarkAllNotificationsRead,
  onOpenNavigation,
  navigationButtonRef,
  navigationButtonClassName = 'md:hidden',
  className,
  search: pageSearch,
  searchLinks = [],
}: AppHeaderProps) {
  const { t } = useTranslation('common')
  const { isDark, toggleTheme } = useTheme()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const search = pageSearch ?? {
    value: query,
    onChange: setQuery,
    label: t('search.pages'),
  }
  const results = searchLinks.filter((link) =>
    foldVietnamese(link.label).includes(foldVietnamese(query.trim()))
  )
  const [searchOpen, setSearchOpen] = useState(false)
  const [activeResult, setActiveResult] = useState(0)
  const [dismissed, setDismissed] = useState(false)
  const showResults = !pageSearch && !!query.trim() && !dismissed
  const choosePage = (to: string) => {
    setQuery('')
    setSearchOpen(false)
    setDismissed(true)
    navigate(to)
  }
  const searchId = useId()
  const searchInput = useRef<HTMLInputElement>(null)
  const searchTrigger = useRef<HTMLButtonElement>(null)
  return (
    <header
      className={cn(
        'font-num sticky top-0 z-20 grid min-h-18 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-3 border-b px-3 py-3 sm:px-5 md:px-8',
        search && 'xl:grid-cols-[minmax(0,1fr)_minmax(180px,240px)_auto]',
        'border-hairline bg-header text-text-strong',
        className
      )}
    >
      <div className="text-text-muted order-1 flex min-w-0 items-center gap-2 text-sm sm:gap-3">
        {onOpenNavigation && (
          <button
            ref={navigationButtonRef}
            type="button"
            aria-label={t('navigation.open')}
            aria-haspopup="dialog"
            onClick={onOpenNavigation}
            className={cn(
              'motion-interactive rounded-control flex size-11 shrink-0 items-center justify-center',
              'hover:bg-surface-muted',
              navigationButtonClassName
            )}
          >
            <Menu size={20} aria-hidden="true" />
          </button>
        )}
        <div className="min-w-0 truncate [&>nav]:truncate">{context}</div>
      </div>
      {
        <div
          className={cn(
            'order-2 flex shrink-0 items-center gap-1 sm:gap-2 xl:order-3'
          )}
        >
          {search && (
            <button
              ref={searchTrigger}
              type="button"
              aria-label={search.label}
              title={search.label}
              aria-expanded={searchOpen}
              aria-controls={searchId}
              onClick={() => {
                const next = !searchOpen
                setSearchOpen(next)
                if (next)
                  requestAnimationFrame(() => searchInput.current?.focus())
              }}
              className="rounded-control text-text-muted hover:bg-surface-muted flex size-11 items-center justify-center xl:hidden"
            >
              <Search size={20} aria-hidden="true" />
            </button>
          )}
          <NotificationBell
            notifications={notifications}
            onMarkRead={onMarkNotificationsRead}
            onMarkAllRead={onMarkAllNotificationsRead}
          />
          <AppAccountMenu
            {...account}
            onSignOut={
              account.onSignOut ?? (() => navigate('/login', { replace: true }))
            }
            signOutLabel={
              account.signOutLabel ??
              (account.onSignOut ? undefined : t('actions.exitDemo'))
            }
            isDark={isDark}
            onToggleTheme={toggleTheme}
          />
        </div>
      }
      {search && (
        <div
          className={cn(
            'relative order-3 col-span-2 xl:order-2 xl:col-span-1',
            searchOpen ? 'block' : 'hidden xl:block'
          )}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget))
              setDismissed(true)
          }}
        >
          <label
            id={searchId}
            className={cn(
              'bg-paper hover:border-border-control focus-within:border-accent focus-within:bg-paper order-3 col-span-2 min-h-11 min-w-0 items-center gap-2 rounded-lg border border-transparent px-3 transition-[border-color,background-color] xl:order-2 xl:col-span-1 xl:flex xl:min-h-10',
              searchOpen ? 'flex' : 'hidden'
            )}
          >
            <Search
              size={16}
              aria-hidden="true"
              className="text-text-muted shrink-0"
            />
            <input
              ref={searchInput}
              type="search"
              value={search.value}
              onChange={(event) => {
                search.onChange(event.target.value)
                setActiveResult(0)
                setDismissed(false)
              }}
              onFocus={() => setDismissed(false)}
              role={pageSearch ? undefined : 'combobox'}
              aria-autocomplete={pageSearch ? undefined : 'list'}
              aria-expanded={pageSearch ? undefined : showResults}
              aria-controls={showResults ? `${searchId}-results` : undefined}
              aria-activedescendant={
                showResults && results[activeResult]
                  ? `${searchId}-result-${activeResult}`
                  : undefined
              }
              placeholder={search.label}
              aria-label={search.label}
              onKeyDown={(event) => {
                if (
                  !pageSearch &&
                  (event.key === 'ArrowDown' || event.key === 'ArrowUp') &&
                  results.length
                ) {
                  event.preventDefault()
                  setDismissed(false)
                  setActiveResult(
                    (current) =>
                      (current +
                        (event.key === 'ArrowDown' ? 1 : -1) +
                        results.length) %
                      results.length
                  )
                }
                if (
                  event.key === 'Enter' &&
                  showResults &&
                  results[activeResult] &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault()
                  choosePage(results[activeResult].to)
                }
                if (event.key === 'Escape') {
                  setDismissed(true)
                }
                if (event.key === 'Escape' && searchOpen) {
                  event.preventDefault()
                  setSearchOpen(false)
                  searchTrigger.current?.focus()
                }
              }}
              className="ui-search-input text-text-strong placeholder:text-text-muted w-full min-w-0 bg-transparent text-sm outline-none [&::-webkit-search-cancel-button]:hidden"
            />
            {search.value && (
              <button
                type="button"
                aria-label={t('actions.clear')}
                className="text-fg-muted hover:text-accent-text focus-visible:outline-accent grid size-7 shrink-0 place-items-center rounded"
                onClick={() => {
                  search.onChange('')
                  setDismissed(true)
                  searchInput.current?.focus()
                }}
              >
                <X size={15} aria-hidden="true" />
              </button>
            )}
          </label>
          {showResults && (
            <div className="bg-paper border-border-subtle shadow-overlay rounded-overlay absolute top-full right-0 left-0 z-50 mt-2 overflow-hidden border motion-safe:animate-[notification-enter_160ms_cubic-bezier(0.16,1,0.3,1)_both]">
              <div className="text-fg-muted border-border-subtle border-b px-3 py-2 text-xs font-semibold">
                {t('search.pages')}
              </div>
              <div
                id={`${searchId}-results`}
                role="listbox"
                aria-label={search.label}
                className="max-h-72 overflow-y-auto overscroll-contain p-1.5"
              >
                {results.length ? (
                  results.map((link, index) => (
                    <button
                      type="button"
                      role="option"
                      aria-selected={activeResult === index}
                      id={`${searchId}-result-${index}`}
                      key={link.to}
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseEnter={() => setActiveResult(index)}
                      onClick={() => choosePage(link.to)}
                      className={cn(
                        'focus-visible:outline-accent flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left text-sm',
                        activeResult === index
                          ? 'bg-accent-soft text-accent-text font-semibold'
                          : 'text-fg-strong hover:bg-sunken'
                      )}
                    >
                      <span className="min-w-0 break-words">{link.label}</span>
                      <ArrowUpRight
                        size={16}
                        aria-hidden="true"
                        className="shrink-0"
                      />
                    </button>
                  ))
                ) : (
                  <p role="status" className="text-fg-muted p-3 text-sm">
                    {t('search.noPages')}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </header>
  )
}

export function HeaderActionButton({
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        'motion-interactive rounded-control flex size-11 shrink-0 items-center justify-center text-xs font-bold tracking-wider',
        'text-text-muted hover:bg-surface-muted hover:text-text-strong',
        className
      )}
    />
  )
}
