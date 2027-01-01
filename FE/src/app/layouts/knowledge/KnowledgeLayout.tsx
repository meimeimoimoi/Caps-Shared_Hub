import { useStaffState } from '@/features/auth/hooks/useStaffState'
import { useSidebarCollapsed } from '@/components/ui/layout/use-sidebar-collapsed'
import { cn } from '@/lib/utils'
import { useTranslation } from 'react-i18next'
import { useEffect, useRef, type ReactNode } from 'react'
import {
  BookOpen,
  Database,
  LayoutDashboard,
  LayoutTemplate,
  ListChecks,
  Rss,
  Scale,
  UserRound,
} from 'lucide-react'
import { useDialogMotion } from '@/components/ui/motion'
import { useAccount } from '@/features/auth'
import { StaffPasskeyPanel } from '@/features/auth/components/StaffPasskeyPanel'
import { useNotifications } from '@/features/notifications/hooks/useNotifications'
import { KNOWLEDGE_WORKSPACE_CLASS } from '@/features/knowledgeAdmin-review-approval/constants'
import { AppHeader } from '@/components/ui/layout/app-header'
import {
  AppSidebar,
  type SidebarGroup,
} from '@/components/ui/layout/app-sidebar'
import { type ShellNotification } from '../NotificationBell'
import './knowledge-motion.css'

interface KnowledgeLayoutProps {
  /** Mục sidebar đang mở */
  section:
    | 'overview'
    | 'queue'
    | 'sources'
    | 'documents'
    | 'collection'
    | 'legalSources'
    | 'templates'
    | 'account'
  queueCount: number
  notifications?: ShellNotification[]
  breadcrumb: ReactNode
  /** Tiêu đề tab trình duyệt; bỏ trống thì lấy tên mục sidebar đang chọn */
  title?: string
  /** Bỏ trống thì ẩn ô tìm kiếm */
  search?: string
  onSearchChange?: (value: string) => void
  className?: string
  children: ReactNode
}

/* Khung Knowledge Admin dựng trên chrome dùng chung của team (AppSidebar, AppHeader),
 * cùng cách với DraftLayout: sidebar cố định trên desktop, ngăn kéo <dialog> trên mobile. */
export function KnowledgeLayout({
  section,
  queueCount,
  notifications = [],
  breadcrumb,
  title,
  search,
  onSearchChange,
  children,
  className = KNOWLEDGE_WORKSPACE_CLASS,
}: KnowledgeLayoutProps) {
  const { t } = useTranslation('common')
  const [collapsed, setCollapsed] = useSidebarCollapsed('/knowledge')
  const expanded = !collapsed
  const drawer = useRef<HTMLDialogElement>(null)
  useDialogMotion(drawer, 'drawer-left')
  const drawerTrigger = useRef<HTMLButtonElement>(null)
  // Tài khoản thật hoặc minh họa; dùng chung với trang Tài khoản nên đổi ảnh là header đổi theo
  const staffState = useStaffState()
  const account = useAccount('knowledge')
  const recoveryBell = useNotifications({ staffAccountPath: '/knowledge/account', staffRecoveryOnly: true })

  const groups: SidebarGroup[] = [
    {
      // Không tiêu đề nhóm: AppSidebar chỉ hiện tiêu đề khi có chữ
      id: 'overview',
      label: '',
      items: [
        {
          id: 'overview',
          to: '/knowledge',
          label: 'Tổng quan',
          icon: <LayoutDashboard size={18} />,
          active: section === 'overview',
        },
      ],
    },
    {
      id: 'knowledge',
      label: 'Kho tri thức',
      items: [
        {
          id: 'queue',
          to: '/knowledge/queue',
          label: 'Hàng đợi duyệt',
          icon: <ListChecks size={18} />,
          active: section === 'queue',
          badge: queueCount,
        },
        {
          id: 'documents',
          to: '/knowledge/documents',
          label: 'Phiên bản trong kho',
          icon: <BookOpen size={18} />,
          active: section === 'documents',
        },
        {
          id: 'collection',
          to: '/knowledge/collection',
          label: 'Thu thập bằng AI',
          icon: <Database size={18} />,
          active: section === 'collection',
        },
        {
          id: 'legalSources',
          to: '/knowledge/legal-sources',
          label: 'Văn bản pháp luật',
          icon: <Scale size={18} />,
          active: section === 'legalSources',
        },
        {
          id: 'sources',
          to: '/knowledge/sources',
          label: 'Nguồn thu thập',
          icon: <Rss size={18} />,
          active: section === 'sources',
        },
      ],
    },
    {
      id: 'drafting',
      label: 'Soạn nháp',
      items: [
        {
          id: 'templates',
          // Màn quản lý của Knowledge Admin; /drafts/templates là màn chọn mẫu của người soạn nháp
          to: '/knowledge/templates',
          label: 'Mẫu văn bản',
          icon: <LayoutTemplate size={18} />,
          active: section === 'templates',
        },
      ],
    },
    {
      id: 'system',
      label: 'Hệ thống',
      items: [
        {
          id: 'account',
          to: '/knowledge/account',
          label: 'Tài khoản',
          icon: <UserRound size={18} />,
          active: section === 'account',
        },
      ],
    },
  ]
  // Đặt ở layout để mọi trang Knowledge đều có tiêu đề tab (effect của layout chạy sau effect của trang)
  const pageTitle =
    title ??
    groups.flatMap((g) => g.items).find((i) => i.active)?.label ??
    'Kho tri thức'
  useEffect(() => {
    document.title = `${pageTitle} | Shared Hub`
  }, [pageTitle])
  const closeDrawer = () => drawer.current?.close()

  return (
    <div className={cn('knowledge-workspace bg-desk text-fg min-h-svh', className)}>
      <a
        href="#knowledge-main"
        className="focus:bg-paper sr-only z-50 focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:p-3"
      >
        Bỏ qua điều hướng
      </a>
      <aside
        className={`sidebar-rail bg-sidebar fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-black py-6 md:flex ${expanded ? 'w-60 px-4' : 'w-20 px-3'}`}
      >
        <AppSidebar
          groups={groups}
          navigationLabel="Kho tri thức"
          homeHref="/knowledge"
          collapsed={!expanded}
          onToggleCollapse={() => setCollapsed((v) => !v)}
        />
      </aside>
      <dialog
        ref={drawer}
        aria-label="Điều hướng kho tri thức"
        onClose={() => drawerTrigger.current?.focus()}
        className="bg-sidebar fixed inset-y-0 left-0 m-0 h-dvh max-h-none w-72 max-w-[calc(100vw-32px)] border-0 px-4 py-6 text-white backdrop:bg-black/50 [&[open]]:flex [&[open]]:flex-col"
      >
        <AppSidebar
          groups={groups}
          navigationLabel="Kho tri thức"
          homeHref="/knowledge"
          onNavigate={closeDrawer}
          onClose={closeDrawer}
        />
      </dialog>

      <div className={`sidebar-offset ${expanded ? 'md:ml-60' : 'md:ml-20'}`}>
        <AppHeader
          navigationButtonRef={drawerTrigger}
          onOpenNavigation={() => drawer.current?.showModal()}
          context={<nav aria-label="Breadcrumb">{breadcrumb}</nav>}
          search={
            onSearchChange
              ? {
                  value: search ?? '',
                  onChange: onSearchChange,
                  label: t('search.knowledge'),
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
            // Giống Expert: menu tài khoản luôn có lối vào trang tài khoản
            links: [
              {
                label: 'Tài khoản',
                to: '/knowledge/account',
                icon: <UserRound size={17} />,
                active: section === 'account',
              },
            ],
          }}
          notifications={[...recoveryBell.notifications, ...notifications]}
          onMarkNotificationsRead={recoveryBell.onMarkRead}
        />
        <main
          id="knowledge-main"
          className="px-4 pt-6 pb-12 md:px-6 md:pt-8 lg:px-8"
        >
          {staffState.data === 'VERIFIED' && <StaffPasskeyPanel systemAdmin={false} />}
          {children}
        </main>
      </div>
    </div>
  )
}
