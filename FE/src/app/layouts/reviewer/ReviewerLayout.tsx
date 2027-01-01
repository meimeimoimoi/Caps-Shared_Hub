import { useStaffState } from '@/features/auth/hooks/useStaffState'
import { useSidebarCollapsed } from '@/components/ui/layout/use-sidebar-collapsed'
import { useEffect, useRef } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import {
  History,
  Inbox,
  Layers,
  SlidersHorizontal,
  UserRound,
} from 'lucide-react'
import { AppHeader } from '@/components/ui/layout/app-header'
import {
  AppSidebar,
  type SidebarGroup,
} from '@/components/ui/layout/app-sidebar'
import { useDialogMotion } from '@/components/ui/motion'
import { queuePath } from '@/features/reviewer/queueContext'
import { useReviewerCounts } from '@/features/reviewer/useReviewerQueue'
import { fieldKeys, getPendingFieldChanges } from '@/features/expert-fields/api/fieldsApi'
import { hasAnyPermission, Permission, useAccount, useAuthStore } from '@/features/auth'
import { StaffPasskeyPanel } from '@/features/auth/components/StaffPasskeyPanel'
import { useNotifications } from '@/features/notifications'

function ReviewerShell() {
  const { t } = useTranslation(['reviewer', 'common', 'expertFields'])
  const openCounts = useReviewerCounts()
  const fieldChanges = useQuery({
    queryKey: fieldKeys.pending,
    queryFn: ({ signal }) => getPendingFieldChanges(signal),
  })
  const bell = useNotifications({ staffAccountPath: '/reviewer/account' })
  const location = useLocation()
  const staffState = useStaffState()
  const account = useAccount('reviewer')
  const user = useAuthStore((s) => s.user)
  const pendingWork = [
    { label: t('gate1'), count: openCounts.GATE_1, to: queuePath('GATE_1') },
    { label: t('gate2'), count: openCounts.GATE_2, to: queuePath('GATE_2') },
    { label: t('expertFields:review.title'), count: fieldChanges.data?.length, to: '/reviewer/field-changes' },
  ].flatMap(({ label, count, to }) => user && count && count > 0 ? [{
    id: ['review-queue', user.id, to, count].join(':'),
    text: t('pendingWork', { label, count }),
    to,
  }] : [])
  const [collapsed, setCollapsed] = useSidebarCollapsed('/reviewer')
  const drawer = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  useDialogMotion(drawer, 'drawer-left')
  const gate = /^\/reviewer\/gate-1(?:\/|$)/.test(location.pathname)
    ? 'GATE_1'
    : /^\/reviewer\/gate-2(?:\/|$)/.test(location.pathname)
      ? 'GATE_2'
      : null
  const isHistory = location.pathname.endsWith('/history')
  const isAccount = location.pathname.endsWith('/account')
  const isFieldChanges = location.pathname.endsWith('/field-changes')
  const isDataPolicy = location.pathname.endsWith('/data-policy')
  const title = isAccount
    ? t('account')
    : isDataPolicy
      ? t('dataPolicy')
    : isFieldChanges
      ? t('expertFields:review.title')
    : isHistory
      ? t('history')
      : gate === 'GATE_1'
        ? t('gate1')
        : gate === 'GATE_2'
          ? t('gate2')
          : t('queue')
  useEffect(() => {
    document.title = `${title} | Shared Hub`
  }, [title])
  const isQueue =
    location.pathname === '/reviewer' || location.pathname === '/reviewer/'
  const totalOpen = openCounts.GATE_1 != null && openCounts.GATE_2 != null
    ? openCounts.GATE_1 + openCounts.GATE_2 : undefined
  const filters = new URLSearchParams(location.search)
  for (const key of [...filters.keys()]) {
    if (!['q', 'claim', 'sort', 'size'].includes(key)) filters.delete(key)
  }
  const queueLink = (stage: string) => `${queuePath(stage)}${filters.size ? `?${filters}` : ''}`
  const groups: SidebarGroup[] = [
    {
      id: 'reviewer',
      label: t('reviewGroup'),
      items: [
        {
          id: 'queue',
          to: queueLink('ALL'),
          label: t('queue'),
          icon: <Inbox size={18} />,
          active: isQueue,
          badge: totalOpen,
          children: [
            { id: 'gate1', to: queueLink('GATE_1'), label: t('gate1'), active: gate === 'GATE_1', badge: openCounts.GATE_1 },
            { id: 'gate2', to: queueLink('GATE_2'), label: t('gate2'), active: gate === 'GATE_2', badge: openCounts.GATE_2 },
          ],
        },
        {
          id: 'field-changes',
          to: '/reviewer/field-changes',
          label: t('expertFields:review.title'),
          icon: <Layers size={18} />,
          active: isFieldChanges,
          badge: fieldChanges.data?.length,
        },
      ],
    },
    {
      id: 'lookup',
      label: t('lookupGroup'),
      items: [
        {
          id: 'history',
          to: '/reviewer/history',
          label: t('history'),
          icon: <History size={18} />,
          active: isHistory,
        },
      ],
    },
    ...(import.meta.env.DEV &&
    hasAnyPermission(user, [Permission.PrivacyPolicyApprove, Permission.AccountClosureApprove])
      ? [{
          id: 'privacy',
          label: t('privacyGroup'),
          items: [{
            id: 'data-policy',
            to: '/reviewer/data-policy',
            label: t('dataPolicy'),
            icon: <SlidersHorizontal size={18} />,
            active: isDataPolicy,
          }],
        }]
      : []),
    {
      id: 'system',
      items: [
        {
          id: 'account',
          to: '/reviewer/account',
          label: t('account'),
          icon: <UserRound size={18} />,
          active: isAccount,
        },
      ],
    },
  ]
  const sidebarProps = {
    groups,
    navigationLabel: t('workspace'),
    homeHref: '/reviewer',
    badgeVariant: 'muted' as const,
  }
  const close = () => drawer.current?.close()
  return (
    <div className="bg-canvas text-text min-h-svh">
      <a
        href="#reviewer-main"
        className="bg-surface sr-only z-50 focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:p-3"
      >
        {t('common:navigation.skipWorkspace')}
      </a>
      <aside
        className={`sidebar-rail bg-sidebar border-border fixed inset-y-0 left-0 z-30 hidden flex-col border-r py-6 md:flex ${collapsed ? 'w-20 px-3' : 'w-64 px-4'}`}
      >
        <AppSidebar
          {...sidebarProps}
          collapsed={collapsed}
          onToggleCollapse={() => setCollapsed(!collapsed)}
        />
      </aside>
      <dialog
        ref={drawer}
        aria-label={t('workspace')}
        onClose={() => trigger.current?.focus()}
        className="bg-sidebar fixed inset-y-0 left-0 m-0 h-dvh max-h-none w-72 max-w-[calc(100vw-32px)] border-0 px-4 py-6 backdrop:bg-black/50 [&[open]]:flex [&[open]]:flex-col"
      >
        <AppSidebar {...sidebarProps} onClose={close} onNavigate={close} />
      </dialog>
      <div className={`sidebar-offset ${collapsed ? 'md:ml-20' : 'md:ml-64'}`}>
        <AppHeader
          navigationButtonRef={trigger}
          onOpenNavigation={() => drawer.current?.showModal()}
          context={title}
          notifications={[...bell.notifications, ...pendingWork]}
          onMarkNotificationsRead={bell.onMarkRead}
          onMarkAllNotificationsRead={bell.onMarkAllRead}
          account={{
            name: account.name,
            avatarUrl: account.avatarUrl,
            onSignOut: account.logout,
            links: [
              {
                label: t('account'),
                to: '/reviewer/account',
                icon: <UserRound size={17} />,
                active: isAccount,
              },
            ],
          }}
          searchLinks={groups
            .flatMap((group) => group.items.flatMap((item) => [item, ...(item.children ?? [])]))
            .flatMap((item) =>
              item.to ? [{ to: item.to, label: item.label }] : []
            )}
        />
        <main
          id="reviewer-main"
          tabIndex={-1}
          // Skip-link target only: clicking empty space focuses it, which must not draw a focus ring
          className="mx-auto min-w-0 w-full max-w-[1440px] px-4 py-8 outline-none sm:px-6 lg:px-8"
        >
          {staffState.data === 'VERIFIED' && <StaffPasskeyPanel systemAdmin={false} />}
          <Outlet />
        </main>
      </div>
    </div>
  )
}
export default function ReviewerLayout() {
  return <ReviewerShell />
}
