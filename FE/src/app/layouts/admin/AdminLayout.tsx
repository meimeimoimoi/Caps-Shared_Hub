import { AdminEmptyStates } from '@/components/ui/feedback/empty-state'
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  BadgeCheck,
  Banknote,
  ClipboardCheck,
  CreditCard,
  ChartColumn,
  FileText,
  Landmark,
  ListChecks,
  Lock,
  LayoutDashboard,
  Flag,
  Scale,
  ShieldAlert,
  MessageSquareWarning,
  ShieldQuestion,
  SlidersHorizontal,
  Tag,
  UserCog,
  UserRound,
  Users,
  UsersRound,
  type LucideIcon,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  AppSidebar,
  type SidebarGroup,
  type SidebarChild,
} from '@/components/ui/layout/app-sidebar'
import { AppHeader } from '@/components/ui/layout/app-header'
import { useFormatters } from '@/hooks/useFormatters'
import {
  Permission,
  SYSTEM_LOG_READ,
  hasAnyPermission,
  useAccount,
  useAuthStore,
} from '@/features/auth'
import { useDialogMotion } from '@/components/ui/motion'
import { StaffPasskeyPanel } from '@/features/auth/components/StaffPasskeyPanel'
import { useNotifications } from '@/features/notifications/hooks/useNotifications'
import { type ShellNotification } from '../NotificationBell'

export const systemLogViews = [
  ['authentication', Permission.AuthenticationLogRead],
  ['activity', Permission.AuditLogRead],
  ['access', Permission.SensitiveAuditRead],
] as const

export const policyViews = [
  { id: 'policy', label: 'Chính sách', to: '/admin/data-policy' },
  { id: 'requests', label: 'Yêu cầu xóa', to: '/admin/data-policy?view=requests' },
  { id: 'monitoring', label: 'Giám sát', to: '/admin/data-policy?view=monitoring' },
]

export interface NavItem {
  children?: SidebarChild[]
  label: string
  icon: LucideIcon
  to?: string // không có = chưa có route
  active?: boolean
  badge?: number
  /** Shown locked with this hint instead of as a link (area not connected yet) */
  lockedHint?: string
}

export interface NavGroup {
  group: string
  items: NavItem[]
}

interface ShellPageProps {
  breadcrumb: ReactNode
  /** Tiêu đề tab trình duyệt; bỏ trống thì lấy tên mục sidebar đang chọn */
  title?: string
  /** Bỏ trống thì ẩn ô tìm kiếm */
  search?: string
  /** Gợi ý trong ô tìm kiếm; mặc định "Tìm theo tên hoặc email" */
  searchLabel?: string
  onSearchChange?: (value: string) => void
  /** Danh sách trong popover chuông; có mục thì hiện chấm đỏ */
  notifications?: ShellNotification[]
  children: ReactNode
}

interface AdminLayoutProps extends ShellPageProps {
  activeView?: string
  canMonitor?: boolean
  /** Mục sidebar đang mở */
  section:
    | 'overview'
    | 'pending'
    | 'competency'
    | 'approvals'
    | 'platformFees'
    | 'expertPolicy'
    | 'dataPolicy'
    | 'legal'
    | 'assignments'
    | 'experts'
    | 'excuseRequests'
    | 'disputes'
    | 'claims'
    | 'expertReports'
    | 'chatReports'
    | 'escrow'
    | 'revenue'
    | 'bankAccounts'
    | 'refundAccounts'
    | 'pricing'
    | 'reviewChecklists'
    | 'users'
    | 'lockedAccounts'
    | 'sensitiveAudit'
    | 'account'
  pendingCount: number
  disputeCount?: number
  /** Final approvals past their due time */
  approvalOverdueCount?: number
  /** Everything waiting for final approval; the badge shows it, overdue or not */
  approvalPendingCount?: number
  /** Expert excuse requests waiting for a decision */
  excuseRequestCount?: number
  /** Locked accounts whose owner sent an explanation */
  appealCount?: number
  /** Clients' reports about experts waiting for staff */
  reportCount?: number
  /** Compensation claims waiting for the admin's next step */
  claimCount?: number
  /** The users endpoint is not on the server yet */
  usersUnavailable?: boolean
  /** Payouts and refunds that failed and need a retry */
  payoutFailedCount?: number
  /** Expert bank accounts waiting for verification */
  bankAccountCount?: number
  /** Template versions waiting for approval */
  templateApprovalCount?: number
  /** The disputes queue is not open to this account */
  disputesUnavailable?: boolean
}

export function AdminLayout({
  activeView,
  canMonitor,
  section,
  pendingCount,
  disputeCount,
  approvalOverdueCount,
  approvalPendingCount,
  excuseRequestCount,
  appealCount,
  reportCount,
  claimCount,
  usersUnavailable,
  payoutFailedCount,
  bankAccountCount,
  templateApprovalCount,
  disputesUnavailable,
  ...page
}: AdminLayoutProps) {
  const { t } = useTranslation('admin')
  // Match navigation to the permissions enforced by each API.
  const user = useAuthStore((s) => s.user)
  const canReview = hasAnyPermission(user, [Permission.ExpertReview])
  const canApprove = hasAnyPermission(user, [Permission.ExpertApprove])
  const canManagePricing = hasAnyPermission(user, [Permission.PricingManage])
  const isSystemAdmin = hasAnyPermission(user, [Permission.UserManage])
  const allGroups: NavGroup[] = [
    {
      // Không tiêu đề nhóm: AppSidebar chỉ hiện tiêu đề khi có chữ
      group: '',
      items: [
        {
          label: t('navigation.overview'),
          icon: LayoutDashboard,
          to: '/admin',
          active: section === 'overview',
        },
      ],
    },
    {
      group: t('navigation.expertReview'),
      items: [
        {
          label: t('navigation.pendingExperts'),
          icon: FileText,
          to: '/reviewer/gate-1',
          active: section === 'pending',
          badge: pendingCount,
        },
        {
          label: t('navigation.competencyReview'),
          icon: ClipboardCheck,
          to: '/reviewer/gate-2',
          active: section === 'competency',
        },
        {
          label: t('navigation.finalApproval'),
          icon: BadgeCheck,
          to: '/admin/experts/approvals',
          active: section === 'approvals',
          badge: approvalPendingCount || approvalOverdueCount,
        },
        {
          label: t('navigation.assignments'),
          icon: UserCog,
          to: '/admin/experts/assignments',
          active: section === 'assignments',
        },
        {
          label: t('navigation.manageExperts'),
          icon: Users,
          to: '/admin/experts',
          active: section === 'experts',
        },
        {
          label: t('navigation.excuseRequests'),
          icon: ShieldQuestion,
          to: '/admin/experts/excuse-requests',
          active: section === 'excuseRequests',
          badge: excuseRequestCount,
        },
      ],
    },
    {
      group: t('navigation.operations'),
      items: [
        {
          label: t('navigation.complaints'),
          icon: Flag,
          to: '/admin/disputes',
          lockedHint: disputesUnavailable
            ? t('navigation.notConnected')
            : undefined,
          active: section === 'disputes',
          badge: disputeCount,
        },
        {
          label: t('navigation.claims'),
          icon: Scale,
          to: '/admin/claims',
          lockedHint: disputesUnavailable
            ? t('navigation.notConnected')
            : undefined,
          active: section === 'claims',
          badge: claimCount,
        },
        {
          label: t('navigation.expertReports'),
          icon: ShieldAlert,
          to: '/admin/expert-reports',
          lockedHint: disputesUnavailable
            ? t('navigation.notConnected')
            : undefined,
          active: section === 'expertReports',
          badge: reportCount,
        },
        {
          label: t('navigation.chatReports'),
          icon: MessageSquareWarning,
          to: '/admin/chat-reports',
          active: section === 'chatReports',
        },
        {
          label: t('navigation.payouts'),
          icon: CreditCard,
          to: '/admin/escrow',
          active: section === 'escrow',
          children: [
            {
              id: 'payouts',
              label: t('payouts.ui.queueTitle'),
              to: '/admin/escrow',
              active: section === 'escrow' && activeView === 'payouts',
            },
            {
              id: 'escrows',
              label: t('payouts.ui.escrowTab'),
              to: '/admin/escrow?view=escrows',
              active: section === 'escrow' && activeView === 'escrows',
            },
          ],
          badge: payoutFailedCount,
        },
        {
          label: t('navigation.revenue'),
          icon: ChartColumn,
          to: '/admin/revenue',
          active: section === 'revenue',
        },
        {
          label: t('navigation.bankAccounts'),
          icon: Landmark,
          to: '/admin/bank-accounts',
          active: section === 'bankAccounts',
          badge: bankAccountCount,
        },
        {
          label: t('navigation.refundAccounts'),
          icon: Landmark,
          to: '/admin/refund-accounts',
          active: section === 'refundAccounts',
        },
      ],
    },
    {
      // Everything that sets money or rules: platform cut, review-fee ranges, vetting parameters
      group: t('navigation.feesAndPolicy'),
      items: [
        {
          label: t('navigation.platformFees'),
          icon: Banknote,
          to: '/admin/platform-fees',
          active: section === 'platformFees',
        },
        {
          label: t('navigation.pricing'),
          icon: Tag,
          to: '/admin/pricing',
          active: section === 'pricing',
        },
        {
          label: t('navigation.reviewChecklists'),
          icon: ListChecks,
          to: '/admin/review-checklists',
          active: section === 'reviewChecklists',
          children: [
            {
              id: 'pending',
              label: t('templateApproval.tabs.pending'),
              to: '/admin/review-checklists',
              active: section === 'reviewChecklists' && activeView === 'pending',
              badge: templateApprovalCount,
            },
            {
              id: 'approved',
              label: t('templateApproval.tabs.approved'),
              to: '/admin/review-checklists?tab=approved',
              active: section === 'reviewChecklists' && activeView === 'approved',
            },
          ],
          badge: templateApprovalCount,
        },
        {
          label: t('navigation.expertPolicy'),
          icon: SlidersHorizontal,
          to: '/admin/experts/policy',
          active: section === 'expertPolicy',
        },
        ...(import.meta.env.DEV ? [{
          label: 'Văn bản pháp lý',
          icon: FileText,
          to: '/admin/legal',
          active: section === 'legal',
          children: [
            ['documents','Quản lý văn bản'],['appendices','Phụ lục hợp đồng'],['signed','Hợp đồng đã ký'],['versions','Lịch sử phiên bản'],['audit','Nhật ký thay đổi'],['consents','Lịch sử xác nhận']
          ].map(([id,label])=>({id,label,to:'/admin/legal?view='+id,active:section==='legal' && activeView===id})),
        }] : []),
        ...(import.meta.env.DEV
          ? [
              {
                label: 'Chính sách bảo vệ dữ liệu',
                icon: SlidersHorizontal,
                to: '/admin/data-policy',
                active: section === 'dataPolicy',
                children: policyViews
                  .filter(view => view.id !== 'monitoring' || canMonitor)
                  .map(view => ({ ...view, active: section === 'dataPolicy' && activeView === view.id })),
              },
            ]
          : []),
      ],
    },
    {
      group: t('navigation.system'),
      items: [
        {
          label: t('systemLog.title'),
          icon: ShieldAlert,
          to: '/admin/sensitive-audit',
          active: section === 'sensitiveAudit',
          children: systemLogViews
            .filter(([, permission]) => hasAnyPermission(user, [permission]))
            .map(([id]) => ({
              id,
              label: t(`systemLog.tabs.${id}`),
              to: `/admin/sensitive-audit?view=${id}`,
              active: section === 'sensitiveAudit' && activeView === id,
            })),
        },
        {
          label: t('navigation.users'),
          icon: UsersRound,
          to: '/admin/users',
          lockedHint: usersUnavailable
            ? t('navigation.notConnected')
            : undefined,
          active: section === 'users',
        },
        {
          label: t('navigation.lockedAccounts'),
          icon: Lock,
          to: '/admin/users/locked',
          lockedHint: usersUnavailable
            ? t('navigation.notConnected')
            : undefined,
          active: section === 'lockedAccounts',
          badge: appealCount,
        },
        {
          label: t('navigation.accounts'),
          icon: UserRound,
          to: '/admin/account',
          active: section === 'account',
        },
        // ponytail: bỏ mục Cài đặt (chưa có trang, hiện mờ dễ tưởng lỗi); thêm lại khi có màn cấu hình hệ thống
      ],
    },
  ]
  const pricingRoutes = ['/admin/platform-fees']
  const reviewerRoutes = ['/reviewer/gate-1', '/reviewer/gate-2']
  const approvalRoutes = [
    '/admin/experts/approvals',
    '/admin/experts/assignments',
    '/admin/experts/policy',
    '/admin/data-policy',
    '/admin/experts/excuse-requests',
  ]
  const adminRoutes = [
    '/admin',
    '/admin/experts',
    '/admin/disputes',
    '/admin/claims',
    '/admin/expert-reports',
    '/admin/chat-reports',
    '/admin/escrow',
    '/admin/revenue',
    '/admin/bank-accounts',
    '/admin/refund-accounts',
    '/admin/pricing',
    '/admin/users',
    '/admin/legal',
    '/admin/users/locked',
  ]
  const allowed = allGroups
    .map((g) => ({
      ...g,
      items: g.items.filter((i) => {
        if (!i.to) return false
        if (reviewerRoutes.includes(i.to)) return canReview
        if (approvalRoutes.includes(i.to)) return canApprove
        if (i.to === '/admin/review-checklists')
          return hasAnyPermission(user, [Permission.TemplateApprove])
        if (pricingRoutes.includes(i.to)) return canManagePricing
        if (i.to === '/admin/account') return isSystemAdmin || canReview
        if (i.to === '/admin/sensitive-audit')
          return hasAnyPermission(user, SYSTEM_LOG_READ)
        if (adminRoutes.includes(i.to)) return isSystemAdmin
        return false
      }),
    }))
    .filter((g) => g.items.length > 0)
  // Areas that are not connected yet leave their groups and sit together at the end, so the
  // working console reads complete and the group title says once what they have in common
  const soon = allowed.flatMap((g) => g.items.filter((i) => i.lockedHint))
  const nav = [
    ...allowed
      .map((g) => ({ ...g, items: g.items.filter((i) => !i.lockedHint) }))
      .filter((g) => g.items.length > 0),
    ...(soon.length ? [{ group: t('navigation.soonGroup'), items: soon }] : []),
  ]

  return <RoleShell nav={nav} {...page} />
}

// Admin routes mount separate shells. Keep each navigation pane's offset across those mounts.
const sidebarScroll = { desktop: 0, drawer: 0 }

interface RoleShellProps extends ShellPageProps {
  nav: NavGroup[]
  searchPlaceholder?: string
}

export function RoleShell({
  nav,
  breadcrumb,
  title,
  search,
  searchLabel,
  onSearchChange,
  notifications = [],
  children,
}: RoleShellProps) {
  const [collapsed, setCollapsed] = useState(false)
  const drawer = useRef<HTMLDialogElement>(null)
  const desktopNavigation = useRef<HTMLElement>(null)
  const drawerNavigation = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (desktopNavigation.current)
      desktopNavigation.current.scrollTop = sidebarScroll.desktop
  }, [])
  useDialogMotion(drawer, 'drawer-left')
  const drawerTrigger = useRef<HTMLButtonElement>(null)
  const { t } = useTranslation(['common', 'admin'])
  const { number } = useFormatters()
  // Tài khoản thật hoặc minh họa; dùng chung với trang Tài khoản nên đổi ảnh là header đổi theo
  const account = useAccount('admin')
  const staffBell = useNotifications({
    staffAccountPath: '/admin/account',
    staffRecoveryOnly: true,
    includeSensitiveAuditAlerts: true,
  })
  const user = useAuthStore((state) => state.user)
  const groups: SidebarGroup[] = nav.map(({ group, items }, groupIndex) => ({
    id: `admin-group-${groupIndex}`,
    label: group,
    items: items.map(
      ({ label, icon: Icon, to, active, badge, lockedHint, children }, itemIndex) => ({
        id: to ?? `admin-item-${groupIndex}-${itemIndex}`,
        label,
        icon: <Icon size={18} />,
        children,
        // A locked item still links to its page, which explains it is not connected yet;
        // the sidebar adds a lock and the hint, and a locked area never shows a count
        to,
        active,
        badge:
          !lockedHint && badge != null && badge > 0 ? number(badge) : undefined,
        lockedHint,
        // Admin areas are locked only because they are not connected yet, never by permission
        lockedKind: 'soon' as const,
      })
    ),
  }))
  // Đặt ở layout để mọi trang admin đều có tiêu đề tab (effect của layout chạy sau effect của trang)
  const pageTitle =
    title ??
    nav.flatMap((g) => g.items).find((i) => i.active)?.label ??
    'Shared Hub'
  useEffect(() => {
    document.title = `${pageTitle} | Shared Hub`
  }, [pageTitle])
  const openDrawer = () => {
    drawer.current?.showModal()
    if (drawerNavigation.current)
      drawerNavigation.current.scrollTop = sidebarScroll.drawer
  }
  const closeDrawer = () => drawer.current?.close()
  return (
    <div
      data-density="compact"
      className="bg-desk-2 text-fg min-h-svh [&_h1:not(.legal-typeset_*)]:text-[30px]! max-sm:[&_h1:not(.legal-typeset_*)]:text-[27px]! [&_:is(h1,h2,h3):not(.legal-typeset_*)]:font-sans! [&_:is(h1,h2,h3):not(.legal-typeset_*)]:font-semibold!"
    >
      <a
        href="#admin-main"
        className="focus:bg-paper sr-only z-50 focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:p-3"
      >
        {t('navigation.skipWorkspace')}
      </a>
      <aside
        className={`sidebar-rail bg-sidebar fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-black py-6 md:flex ${collapsed ? 'w-20' : 'w-60'} px-3`}
      >
        <AppSidebar
          groups={groups}
          navigationLabel={t('common:navigation.admin')}
          homeHref="/admin"
          navigationRef={desktopNavigation}
          onNavigationScroll={({ currentTarget }) => {
            if (currentTarget.clientHeight)
              sidebarScroll.desktop = currentTarget.scrollTop
          }}
          collapsed={collapsed}
          onToggleCollapse={() => setCollapsed((value) => !value)}
        />
      </aside>
      <dialog
        ref={drawer}
        aria-label={t('common:navigation.admin')}
        onClose={() => drawerTrigger.current?.focus()}
        className="bg-sidebar fixed inset-y-0 left-0 m-0 h-dvh max-h-none w-72 max-w-[calc(100vw-32px)] border-0 px-4 py-6 text-white backdrop:bg-black/50 [&[open]]:flex [&[open]]:flex-col"
      >
        <AppSidebar
          groups={groups}
          navigationLabel={t('common:navigation.admin')}
          homeHref="/admin"
          navigationRef={drawerNavigation}
          onNavigationScroll={({ currentTarget }) => {
            if (currentTarget.clientHeight)
              sidebarScroll.drawer = currentTarget.scrollTop
          }}
          onNavigate={closeDrawer}
          onClose={closeDrawer}
        />
      </dialog>
      <div className={`sidebar-offset ${collapsed ? 'md:ml-20' : 'md:ml-60'}`}>
        <AppHeader
          navigationButtonRef={drawerTrigger}
          onOpenNavigation={openDrawer}
          context={
            breadcrumb ? (
              <nav aria-label={t('common:navigation.breadcrumb')}>
                {breadcrumb}
              </nav>
            ) : null
          }
          search={
            onSearchChange
              ? {
                  value: search ?? '',
                  onChange: onSearchChange,
                  label: searchLabel ?? t('admin:search.placeholder'),
                }
              : undefined
          }
          searchLinks={groups.flatMap((group) =>
            group.items.flatMap((item) =>
              item.to ? [{ label: item.label, to: item.to }] : []
            )
          )}
          account={{
            name: account.name,
            avatarUrl: account.avatarUrl,
            onSignOut: account.logout,
            // Giống Expert: menu tài khoản có lối vào trang tài khoản, lấy từ mục sidebar cho khớp nhãn và trạng thái
            links: nav
              .flatMap((g) => g.items)
              .filter((item) => item.to === '/admin/account')
              .map(({ label, icon: Icon, active }) => ({
                label,
                to: '/admin/account',
                icon: <Icon size={17} />,
                active,
              })),
          }}
          notifications={[...staffBell.notifications, ...notifications]}
          onMarkNotificationsRead={staffBell.onMarkRead}
        />
        <main
          id="admin-main"
          tabIndex={-1}
          // Skip-link target only: clicking empty space focuses it, which must not draw a focus ring
          className="animate-enter min-w-0 px-4 pt-6 pb-12 outline-none md:px-6 md:pt-8 lg:px-8"
        >
          {import.meta.env.VITE_STAFF_VERIFICATION === 'true' && (
            <StaffPasskeyPanel
              systemAdmin={hasAnyPermission(user, [Permission.UserManage])}
            />
          )}
          <AdminEmptyStates>{children}</AdminEmptyStates>
        </main>
      </div>
    </div>
  )
}
