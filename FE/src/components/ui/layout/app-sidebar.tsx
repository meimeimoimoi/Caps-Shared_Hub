import { useId, type ReactNode, type Ref, type UIEventHandler } from 'react'
import { Link } from 'react-router-dom'
import { Lock, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react'
import { BrandLogo } from '@/components/ui/display/brand-logo'
import brandMark from '@/assets/logo-icon.svg'
import { useTranslation } from 'react-i18next'

export interface SidebarChild {
  id: string
  to: string
  label: string
  active?: boolean
  badge?: ReactNode
}

export interface SidebarItem {
  id: string
  to?: string
  label: string
  icon: ReactNode
  active?: boolean
  badge?: ReactNode
  /** Always-visible text navigation below the parent when expanded. */
  children?: SidebarChild[]
  /** Locked item (no `to`): shows a lock and explains when it opens */
  lockedHint?: string
  /** 'soon': not connected yet; the item sits in its own "soon" group, so it shows no lock */
  lockedKind?: 'lock' | 'soon'
}
export interface SidebarGroup {
  id: string
  label?: string
  items: SidebarItem[]
}
interface AppSidebarProps {
  groups: SidebarGroup[]
  navigationLabel: string
  /** Where the logo leads; staff layouts pass their workspace home */
  homeHref?: string
  collapsed?: boolean
  badgeVariant?: 'accent' | 'muted'
  onToggleCollapse?: () => void
  onNavigate?: () => void
  onClose?: () => void
  navigationRef?: Ref<HTMLElement>
  onNavigationScroll?: UIEventHandler<HTMLElement>
}

/** Shared chrome only. Each layout owns routes, permissions and collapse state. */
export function AppSidebar({
  groups,
  navigationLabel,
  homeHref = '/',
  collapsed = false,
  badgeVariant = 'accent',
  onToggleCollapse,
  onNavigate,
  onClose,
  navigationRef,
  onNavigationScroll,
}: AppSidebarProps) {
  const { t } = useTranslation('common')
  const navigationId = useId()
  return (
    <div className="on-ink flex min-h-0 flex-1 flex-col text-[var(--ui-sidebar-text)]">
      <div className="mb-9 flex shrink-0 items-center gap-2 px-1">
        {/* Logo links to the landing page. Two stacked logos crossfade with the sidebar width (sidebar-rail) */}
        <Link
          to={homeHref}
          onClick={onNavigate}
          aria-label={t('navigation.home')}
          className="rounded-control relative h-11 min-w-0 flex-1 overflow-hidden transition-opacity hover:opacity-85"
        >
          <span
            aria-hidden={collapsed}
            className={`sidebar-fade absolute inset-y-0 left-0 ${collapsed ? 'opacity-0' : 'opacity-100'}`}
          >
            <BrandLogo plate="always" className="h-11 w-[200px] rounded-md" />
          </span>
          <img
            src={brandMark}
            alt={collapsed ? 'Shared Hub' : ''}
            aria-hidden={!collapsed}
            width={36}
            height={41}
            className={`sidebar-fade absolute top-px left-1/2 h-[41px] w-9 -translate-x-1/2 ${collapsed ? 'opacity-100' : 'opacity-0'}`}
          />
        </Link>
        {onClose && (
          <button
            type="button"
            aria-label={t('navigation.close')}
            onClick={onClose}
            className="rounded-control flex size-11 shrink-0 items-center justify-center hover:bg-white/10 hover:text-white"
          >
            <X size={20} aria-hidden="true" />
          </button>
        )}
      </div>
      <nav
        ref={navigationRef}
        onScroll={onNavigationScroll}
        id={navigationId}
        aria-label={navigationLabel}
        // Scrolls without a visible bar. hide-scrollbar wins over the expert theme, which forces scrollbars
        // in an earlier layer; the utilities cover the other portals, where that class is not loaded
        className="hide-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain ![scrollbar-width:none] [&::-webkit-scrollbar]:!hidden"
      >
        {groups.map((group) => (
          <div key={group.id} className="space-y-0.5">
            {group.label && (
              <div className="relative h-12">
                <span
                  aria-hidden="true"
                  className={`sidebar-fade absolute top-1/2 left-1/2 h-px w-6 -translate-x-1/2 bg-white/15 ${collapsed ? 'opacity-100' : 'opacity-0'}`}
                />
                <h2
                  className={`sidebar-fade absolute bottom-2 left-0 px-4 !font-sans text-[11px] !font-semibold whitespace-nowrap !text-[var(--ui-sidebar-text)] uppercase ${collapsed ? 'sr-only' : 'opacity-100'}`}
                >
                  {group.label}
                </h2>
              </div>
            )}
            {group.items.map((item) => {
              const childActive = item.children?.some((child) => child.active)
              const active = item.active || (collapsed && childActive)
              const content = (
                <>
                  <span
                    aria-hidden="true"
                    className="flex shrink-0 items-center"
                  >
                    {item.icon}
                  </span>
                  <span
                    // Keep labels on one line and reserve space for trailing badges or locks.
                    className={`sidebar-fade min-w-0 flex-1 truncate leading-snug ${item.badge != null ? 'pr-8' : item.lockedHint && item.lockedKind !== 'soon' ? 'pr-5' : ''} ${collapsed ? 'opacity-0' : 'opacity-100'}`}
                  >
                    {item.label}
                    {item.badge != null && collapsed && `, ${item.badge}`}
                    {item.lockedHint && (
                      <span className="sr-only">. {item.lockedHint}</span>
                    )}
                  </span>

                  {item.lockedHint && !collapsed && item.lockedKind !== 'soon' && (
                    <Lock
                      size={14}
                      aria-hidden="true"
                      className="absolute top-1/2 right-3.5 -translate-y-1/2"
                    />
                  )}
                  {item.badge != null &&
                    (collapsed ? (
                      <span
                        aria-hidden="true"
                        className="bg-indicator absolute top-2 right-2 size-2 rounded-full"
                      />
                    ) : (
                      <span className={`absolute top-1/2 right-3.5 inline-flex h-5 min-w-6 -translate-y-1/2 items-center justify-center px-1.5 font-sans text-[11px] leading-none font-medium tabular-nums ${item.children?.length && !active ? 'rounded-md bg-white/10 text-[var(--ui-sidebar-text)]' : badgeVariant === 'muted' ? 'bg-indicator rounded-md text-[var(--ui-on-accent)]' : 'bg-indicator rounded-full text-[var(--ui-on-accent)]'}`}>
                        {item.badge}
                      </span>
                    ))}
                </>
              )
              const className = `relative flex min-h-11 items-center gap-3 overflow-hidden rounded-[10px] py-3 text-sm whitespace-nowrap transition-[color,background-color,padding] duration-[var(--motion-exit)] ease-[var(--motion-ease-enter)] focus-visible:!outline-2 focus-visible:!outline-offset-[-2px] focus-visible:!outline-white/45 ${collapsed ? 'pr-2 pl-[18px]' : 'px-3.5'} ${active ? 'bg-white/10 font-semibold !text-white before:absolute before:inset-y-3 before:left-0 before:w-[3px] before:rounded-r before:bg-[var(--ui-indicator)]' : childActive ? 'font-semibold !text-white' : 'font-medium !text-[var(--ui-sidebar-text)]'} ${item.to ? 'hover:bg-white/10 hover:!text-white' : 'w-full cursor-not-allowed text-left opacity-55'}`
              const itemElement = item.to ? (
                <Link
                  key={item.id}
                  to={item.to}
                  onClick={onNavigate}
                  title={item.lockedHint ? `${item.label} · ${item.lockedHint}` : item.label}
                  aria-current={active ? 'page' : undefined}
                  className={className}
                >
                  {content}
                </Link>
              ) : (
                <button
                  key={item.id}
                  type="button"
                  disabled
                  title={item.lockedHint ?? item.label}
                  className={className}
                >
                  {content}
                </button>
              )
              if (!item.children?.length) return itemElement
              return (
                <div key={item.id}>
                  {itemElement}
                  {!collapsed && (
                    <ul aria-label={item.label} className="mt-1.5 mb-3 ml-5 space-y-0.5 border-l border-white/15 pl-3">
                      {item.children.map((child) => (
                        <li key={child.id}>
                          <Link to={child.to} onClick={onNavigate} title={child.label}
                            aria-current={child.active ? 'page' : undefined}
                            className={`flex min-h-11 items-center gap-2 rounded-lg px-2.5 py-2 text-sm leading-5 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-white/45 ${child.active ? 'bg-white/10 font-semibold text-white' : 'text-[var(--ui-sidebar-text)]'}`}
                          >
                            <span className="min-w-0 flex-1 whitespace-normal">{child.label}</span>
                            {child.badge != null && <span className={`inline-flex h-5 min-w-6 shrink-0 items-center justify-center rounded-md px-1.5 text-[11px] font-medium tabular-nums ${child.active ? 'bg-indicator text-[var(--ui-on-accent)]' : 'bg-white/10 text-[var(--ui-sidebar-text)]'}`}>{child.badge}</span>}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )
            })}
          </div>
        ))}
      </nav>
      {onToggleCollapse && (
        <div className="flex shrink-0 justify-center pt-6">
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={t(
              collapsed ? 'navigation.expand' : 'navigation.collapse'
            )}
            title={t(collapsed ? 'navigation.expand' : 'navigation.collapse')}
            aria-expanded={!collapsed}
            aria-controls={navigationId}
            className="rounded-control flex size-11 items-center justify-center transition-colors hover:bg-white/10 hover:text-white focus-visible:!outline-2 focus-visible:!outline-offset-[-2px] focus-visible:!outline-white/45"
          >
            {collapsed ? (
              <PanelLeftOpen size={20} aria-hidden="true" />
            ) : (
              <PanelLeftClose size={20} aria-hidden="true" />
            )}
          </button>
        </div>
      )}
    </div>
  )
}
