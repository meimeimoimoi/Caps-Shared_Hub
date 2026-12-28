import { useLocation } from 'react-router-dom'
import {
  ArrowLeft,
  LayoutDashboard,
  Inbox,
  Briefcase,
  SlidersHorizontal,
  CreditCard,
  IdCard,
  FileText,
  ClipboardList,
} from 'lucide-react'
import {
  AppSidebar,
  type SidebarGroup,
} from '@/components/ui/layout/app-sidebar'
import { useTranslation } from 'react-i18next'
import {
  useCapabilities,
  useExpertContext,
  type Capability,
} from '@/features/expert-context'
import { useExpertDashboard } from '@/features/expert-dashboard/hooks/useExpertDashboard'
import { useWorkspaceHome } from '@/features/auth/hooks/useWorkspaceHome'
import { EXPERT_SECTIONS } from './ExpertSectionTabs'

export function ExpertSidebar({
  close,
  toggleCollapse,
  isCollapsed = false,
}: {
  close?: () => void
  toggleCollapse?: () => void
  isCollapsed?: boolean
}) {
  const { t } = useTranslation('navigation')
  const { pathname } = useLocation()
  const { has } = useCapabilities()
  const service = useExpertContext().data?.services[0]
  const pricingPath = service
    ? `/expert/services/${encodeURIComponent(service.serviceId)}/pricing`
    : '/expert/services'
  // Applicants use their customer account here; until approved they still belong to the client app
  const { customer } = useWorkspaceHome()
  // Counts like the admin sidebar; a new notification refetches the dashboard, so they stay current
  const dashboard = useExpertDashboard().data
  const work =
    dashboard?.queue.status === 'available' ? dashboard.queue.data.items : []
  const waiting = work.filter(
    (i) => i.status === 'PENDING_EXPERT_RESPONSE'
  ).length
  // Cases the expert has to move: write the review, fix it, or answer a dispute
  const toDo = work.filter(
    (i) =>
      i.status === 'IN_REVIEW' ||
      i.status === 'AWAITING_FIX' ||
      i.status === 'DISPUTED'
  ).length
  // Items whose capability the server has not granted yet stay visible but locked.
  // An item stays active on every page of its section (see ExpertSectionTabs) and on their detail pages.
  const item = (
    to: string,
    label: string,
    icon: SidebarGroup['items'][number]['icon'],
    requires: Capability,
    count = 0,
    section: { to: string }[] = [{ to }],
    detailPrefix = to
  ) => {
    const open = has(requires)
    return {
      id: label,
      to: open ? to : undefined,
      label,
      icon,
      badge: open && count > 0 ? count : undefined,
      active:
        open &&
        (section.some((tab) => tab.to === pathname) ||
          pathname.startsWith(`${detailPrefix}/`)),
      lockedHint: open ? undefined : t('lockedUntilApproved'),
    }
  }
  const [caseTabs, serviceTabs] = EXPERT_SECTIONS
  const groups: SidebarGroup[] = [
    ...(customer
      ? [
          {
            id: 'back-to-client',
            items: [
              {
                id: 'back-to-client',
                to: '/dashboard',
                label: t('backToClient'),
                icon: <ArrowLeft size={18} />,
              },
            ],
          },
        ]
      : []),
    {
      id: 'workspace',
      label: t('expertWork'),
      items: [
        item(
          '/expert/overview',
          t('overview'),
          <LayoutDashboard size={18} />,
          'cases.work'
        ),
        item(
          '/expert/cases',
          t('clientCases'),
          <Inbox size={18} />,
          'cases.work',
          waiting + toDo,
          caseTabs,
          '/expert/cases'
        ),
        item(
          '/expert/income',
          t('income'),
          <CreditCard size={18} />,
          'income.view'
        ),
      ],
    },
    {
      id: 'expert-profile',
      label: t('expertProfileGroup'),
      items: [
        ...(has('profile.public')
          ? [
              item(
                '/expert/bio',
                t('publicProfile'),
                <IdCard size={18} />,
                'profile.public'
              ),
            ]
          : []),
        item(
          '/expert/application',
          t('expertRegistration'),
          <FileText size={18} />,
          'application.view',
          0,
          [{ to: '/expert/application' }, { to: '/expert/qualifications' }],
          '/expert/qualifications'
        ),
      ],
    },
    {
      id: 'expert-setup',
      label: t('expertSetupGroup'),
      items: [
        item(
          pricingPath,
          t('expertPricing'),
          <Briefcase size={18} />,
          'services.manage',
          0,
          [serviceTabs[0]],
          '/expert/services'
        ),
        item(
          '/expert/availability',
          t('expertAvailability'),
          <SlidersHorizontal size={18} />,
          'services.manage'
        ),
      ],
    },
    // An approved expert still follows the cases they booked as a client (no new bookings)
    ...(customer
      ? []
      : [
          {
            id: 'own-bookings',
            items: [
              {
                id: 'own-bookings',
                to: '/cases',
                label: t('ownBookings'),
                icon: <ClipboardList size={18} />,
              },
            ],
          },
        ]),
  ]
  return (
    <AppSidebar
      groups={groups}
      navigationLabel={t('expertPortal')}
      homeHref="/expert"
      collapsed={isCollapsed}
      onToggleCollapse={toggleCollapse}
      onNavigate={close}
      onClose={close}
    />
  )
}
