import { useSidebarCollapsed } from '@/components/ui/layout/use-sidebar-collapsed'
import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Outlet, useLocation } from 'react-router-dom'
import { BriefcaseBusiness } from 'lucide-react'
import { DemoBanner } from '@/components/ui/feedback/demo-banner'
import { AppHeader } from '@/components/ui/layout/app-header'
import { AppSidebar, type SidebarGroup } from '@/components/ui/layout/app-sidebar'
import { useDialogMotion } from '@/components/ui/motion'
import { useAccount } from '@/features/auth/hooks/useAccount'
import { useNotifications } from '@/features/notifications'
import { useAuthGate } from '@/app/routes/useAuthGate'
import { useApprovedExpert } from '@/features/expert-context'
import { PATHS } from '@/lib/paths'
import {
  useUserNavigation,
  type UserNavId,
} from '@/app/layouts/user/useUserNavigation'

const SECTIONS: [string, UserNavId][] = [
  ['/dashboard', 'dashboard'],
  ['/cases', 'cases'],
  ['/wallet', 'wallet'],
  ['/account', 'account'],
]

/** Customer workspace with authentication required in every environment. */
export function ClientLayout() {
  const { t } = useTranslation('reviewCase')
  const { t: nav } = useTranslation('navigation')
  const gate = useAuthGate({ customerArea: true })
  // Same cached query as the gate; true only for an approved expert following their own bookings
  const expert = useApprovedExpert({ enabled: !gate })
  const account = useAccount('client')
  // Case updates (questions, delivery, decisions) reach the client here too, not only by email
  // A client adds and fixes the refund account on the wallet page
  const bell = useNotifications({ bankAccountsPath: '/wallet' })
  const location = useLocation()
  const path = location.pathname
  const [collapsed, setCollapsed] = useSidebarCollapsed('/')
  const expanded = !collapsed
  const drawer = useRef<HTMLDialogElement>(null)
  const drawerTrigger = useRef<HTMLButtonElement>(null)
  useDialogMotion(drawer, 'drawer-left')
  const active = SECTIONS.find(([prefix]) => path.startsWith(prefix))?.[1]
  const clientGroups = useUserNavigation(active)
  // The other client pages send an approved expert back to the portal, so only these links stay
  const groups: SidebarGroup[] = expert
    ? [
        {
          id: 'own-bookings',
          items: [
            ...clientGroups
              .flatMap((g) => g.items)
              .filter((i) => i.id === 'cases' || i.id === 'wallet'),
            {
              id: 'expert-portal',
              to: PATHS.expert,
              label: nav('expertPortal'),
              icon: <BriefcaseBusiness size={18} />,
            },
          ],
        },
      ]
    : clientGroups

  if (gate) return gate

  const page = path.startsWith('/cases/new')
    ? t('request.title')
    : path.startsWith('/cases/')
      ? t('pageTitle')
      : (groups.flatMap((g) => g.items).find((i) => i.active)?.label ??
        t('nav.label'))
  const closeDrawer = () => drawer.current?.close()

  return (
    <div className="client-portal bg-desk-2 text-fg min-h-svh">
      <aside
        className={`sidebar-rail bg-sidebar fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-black py-6 md:flex ${expanded ? 'w-60 px-4' : 'w-20 px-3'}`}
      >
        <AppSidebar
          groups={groups}
          navigationLabel={t('nav.label')}
          collapsed={!expanded}
          onToggleCollapse={() => setCollapsed((v) => !v)}
        />
      </aside>
      <dialog
        ref={drawer}
        aria-label={t('nav.label')}
        onClose={() => drawerTrigger.current?.focus()}
        className="bg-sidebar fixed inset-y-0 left-0 m-0 h-dvh max-h-none w-72 max-w-[calc(100vw-32px)] border-0 px-4 py-6 text-white backdrop:bg-black/50 [&[open]]:flex [&[open]]:flex-col"
      >
        <AppSidebar
          groups={groups}
          navigationLabel={t('nav.label')}
          onNavigate={closeDrawer}
          onClose={closeDrawer}
        />
      </dialog>
      <div className={`sidebar-offset ${expanded ? 'md:ml-60' : 'md:ml-20'}`}>
        <AppHeader
          navigationButtonRef={drawerTrigger}
          notifications={bell.notifications}
          onMarkNotificationsRead={bell.onMarkRead}
          onMarkAllNotificationsRead={bell.onMarkAllRead}
          onOpenNavigation={() => drawer.current?.showModal()}
          context={
            <span aria-current="page" className="text-fg-strong font-semibold">
              {page}
            </span>
          }
          searchLinks={groups.flatMap((g) =>
            g.items.flatMap((i) => (i.to ? [{ label: i.label, to: i.to }] : []))
          )}
          account={{
            name: account.name,
            avatarUrl: account.avatarUrl,
            onSignOut: account.logout,
          }}
        />
        {account.isDemo && (
          <DemoBanner>
            <p>{t('demo.disclosure')}</p>
          </DemoBanner>
        )}
        {/* Client cards are softer than the 4px shared surface radius, matching the drafting pages */}
        <main className="mx-auto w-full max-w-[1280px] px-4 py-6 md:px-8 md:py-10 [&_.paper]:rounded-2xl">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
