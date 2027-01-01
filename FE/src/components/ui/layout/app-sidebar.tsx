import { readSidebarSetting, saveSidebarSetting } from './use-sidebar-collapsed'
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown, Lock, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react'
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
  /** Nested links below the parent. */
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
}: AppSidebarProps) {
  const { t } = useTranslation('common')
  const navigationId = useId()
  const navigationRef = useRef<HTMLElement>(null)
  const scope = `sidebar:${homeHref}:${onClose ? 'drawer' : 'desktop'}`
  const scrollKey = scope + (collapsed ? ':rail' : ':scroll')
  const groupKey = scope + ':closed'
  const [closed, setClosed] = useState(() =>
    new Set(readSidebarSetting(groupKey)?.split('|').filter(Boolean))
  )
  function toggle(id: string) {
    const next = new Set(closed)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setClosed(next)
    saveSidebarSetting(groupKey, [...next].join('|'))
  }

  useLayoutEffect(() => {
    const nav = navigationRef.current
    if (!nav) return
    // A closed mobile dialog has no layout until it becomes visible.
    let visible = false
    function restore() {
      if (!nav) return
      if (!visible && nav.clientHeight) nav.scrollTop = Number(readSidebarSetting(scrollKey)) || 0
      visible = nav.clientHeight > 0
    }
    restore()
    const observer = new ResizeObserver(restore)
    observer.observe(nav)
    return () => observer.disconnect()
  }, [scrollKey])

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
        onScroll={({ currentTarget }) => {
          if (currentTarget.clientHeight) saveSidebarSetting(scrollKey, String(currentTarget.scrollTop))
        }}
        id={navigationId}
        aria-label={navigationLabel}
        // Scrolls without a visible bar. hide-scrollbar wins over the expert theme, which forces scrollbars
        // in an earlier layer; the utilities cover the other portals, where that class is not loaded
        className="hide-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain ![scrollbar-width:none] [&::-webkit-scrollbar]:!hidden"
      >
        {groups.map((group) => {
          const open = collapsed || !group.label || !closed.has(group.id)
          const panelId = navigationId + '-' + group.id
          return (
          <div key={group.id} className="space-y-0.5">
            {group.label && (
              <div className="relative h-12">
                <span
                  aria-hidden="true"
                  className={`sidebar-fade absolute top-1/2 left-1/2 h-px w-6 -translate-x-1/2 bg-white/15 ${collapsed ? 'opacity-100' : 'opacity-0'}`}
                />
                <h2 className="absolute inset-x-0 bottom-1 !font-sans !text-[11px] !font-semibold !text-[var(--ui-sidebar-text)]">
                  {collapsed ? <span className="sr-only">{group.label}</span> : (
                    <button type="button" aria-expanded={open} aria-controls={panelId}
                      onClick={() => toggle(group.id)}
                      className="flex min-h-9 w-full cursor-pointer items-center justify-between gap-1 rounded-lg px-3.5 text-left uppercase hover:bg-white/10 hover:text-white focus:outline-none! focus:shadow-none! focus-visible:bg-white/15 focus-visible:text-white">
                      <span className="truncate">{group.label}</span>
                      <ChevronDown size={15} aria-hidden className={`shrink-0 motion-chevron ${open ? '' : '-rotate-90'}`} />
                    </button>
                  )}
                </h2>
              </div>
            )}
            <div id={panelId} inert={!open} className={`grid sidebar-disclosure motion-disclosure ${open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
            <div className="sidebar-rows min-h-0 space-y-0.5 overflow-hidden">
            {group.items.map((item) => {
              const childKey = group.id + ':' + item.id
              const childrenOpen = !closed.has(childKey)
              const nested = !collapsed && !!item.children?.length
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
                    className={`sidebar-fade min-w-0 flex-1 leading-snug ${nested ? 'whitespace-normal text-pretty wrap-anywhere' : 'truncate'} ${item.badge != null && !nested ? 'pr-7' : item.lockedHint && item.lockedKind !== 'soon' ? 'pr-5' : ''} ${collapsed ? 'opacity-0' : 'opacity-100'}`}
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
                      <span className={`${nested ? 'shrink-0' : 'absolute top-1/2 right-3.5 -translate-y-1/2'} inline-flex h-5 min-w-6 items-center justify-center px-1.5 font-sans text-[11px] leading-none font-medium tabular-nums ${item.children?.length && !active ? 'rounded-md bg-white/10 text-[var(--ui-sidebar-text)]' : badgeVariant === 'muted' ? 'bg-accent rounded-md text-[var(--ui-on-accent)]' : 'bg-accent rounded-full text-[var(--ui-on-accent)]'}`}>
                        {item.badge}
                      </span>
                    ))}
                </>
              )
              const className = `relative flex min-h-11 items-center overflow-hidden rounded-[10px] text-sm whitespace-nowrap ${nested ? 'min-w-0 flex-1 gap-2.5 py-2 pr-1 pl-3.5' : 'gap-3 py-3'} transition-[color,background-color,padding] duration-[var(--motion-exit)] ease-[var(--motion-ease-enter)] focus-visible:!outline-2 focus-visible:!outline-offset-[-2px] focus-visible:!outline-white/45 ${collapsed ? 'pr-2 pl-[18px]' : nested ? '' : 'px-3.5'} ${nested ? (active || childActive ? 'font-semibold !text-white' : 'font-medium !text-[var(--ui-sidebar-text)]') : active ? 'bg-white/10 font-semibold !text-white before:absolute before:inset-y-3 before:left-0 before:w-[3px] before:rounded-r before:bg-[var(--ui-indicator)]' : childActive ? 'font-semibold !text-white' : 'font-medium !text-[var(--ui-sidebar-text)]'} ${item.to ? nested ? 'hover:!text-white' : 'hover:bg-white/10 hover:!text-white' : 'w-full cursor-not-allowed text-left opacity-55'}`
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
              if (!item.children?.length || collapsed) return itemElement
              return (
                <div key={item.id}>
                  <div className={`relative flex items-center rounded-[10px] pr-1 motion-safe:transition-colors hover:bg-white/10 ${active || childActive ? 'before:absolute before:inset-y-3 before:left-0 before:w-[3px] before:rounded-r before:bg-[var(--ui-indicator)]' : ''} ${active && !(childActive && childrenOpen) ? 'bg-white/10' : ''}`}>
                    {itemElement}
                    <button type="button" aria-label={item.label} aria-expanded={childrenOpen} aria-controls={panelId + childKey}
                      onClick={() => toggle(childKey)}
                      className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-md motion-safe:transition-colors hover:bg-white/10 hover:text-white focus:outline-none! focus:shadow-none! focus-visible:bg-white/15 focus-visible:text-white">
                      <ChevronDown size={16} aria-hidden className={`motion-chevron ${childrenOpen ? '' : '-rotate-90'}`} />
                  </button>
                  </div>
                  <div id={panelId + childKey} inert={!childrenOpen} className={`grid sidebar-disclosure motion-disclosure ${childrenOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
                    <div className="min-h-0 overflow-hidden">
                    <ul aria-label={item.label} className="sidebar-rows mt-1 mb-2 ml-5 space-y-0.5 border-l border-white/15 pl-2">
                      {item.children.map((child) => (
                        <li key={child.id}>
                          <Link to={child.to} onClick={onNavigate} title={child.label}
                            aria-current={child.active ? 'page' : undefined}
                            className={`flex min-h-11 items-center gap-2 rounded-lg px-2.5 py-2 text-sm leading-5 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-white/45 ${child.active ? 'bg-white/10 font-semibold text-white' : 'text-[var(--ui-sidebar-text)]'}`}
                          >
                            <span className="min-w-0 flex-1 whitespace-normal">{child.label}</span>
                            {child.badge != null && <span className={`inline-flex h-5 min-w-6 shrink-0 items-center justify-center rounded-md px-1.5 text-[11px] font-medium tabular-nums ${child.active ? 'bg-accent text-[var(--ui-on-accent)]' : 'bg-white/10 text-[var(--ui-sidebar-text)]'}`}>{child.badge}</span>}
                          </Link>
                        </li>
                      ))}
                    </ul>
                    </div>
                  </div>
                </div>
              )
            })}
            </div>
            </div>
          </div>
          )
        })}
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
