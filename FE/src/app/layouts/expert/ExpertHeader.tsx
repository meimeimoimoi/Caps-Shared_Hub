import { useLocation } from 'react-router-dom'
import { Settings, UserRound } from 'lucide-react'
import { AppHeader } from '@/components/ui/layout/app-header'
import { useAccount, useAuth } from '@/features/auth'
import { useExpertContext } from '@/features/expert-context'
import { DEFAULT_HOME } from '@/features/auth/utils/returnPath'
import { useNotifications } from '@/features/notifications'
import { useTranslation } from 'react-i18next'

// Same labels as the sidebar, so the header names the page the way the menu does
const pageKeys = {
  application: 'expertRegistration',
  qualifications: 'expertRegistration',
  overview: 'overview',
  queue: 'workQueue',
  active: 'activeCases',
  cases: 'clientCases',
  services: 'servicesArea',
  availability: 'availability',
  income: 'income',
  bio: 'publicProfile',
  profile: 'pages.profile',
  settings: 'settings',
} as const

export function ExpertHeader({
  openNavigation,
}: {
  openNavigation: () => void
}) {
  const { t } = useTranslation(['common', 'navigation'])
  const { data } = useExpertContext()
  const { logout } = useAuth()
  // Ảnh đại diện dùng chung với trang Settings: đổi ở đó là header đổi theo
  const { avatarUrl } = useAccount('expert')
  const bell = useNotifications({ expertCases: true })
  const location = useLocation()
  const scenario = new URLSearchParams(location.search).get('scenario')
  const scenarioSearch = scenario ? `?scenario=${encodeURIComponent(scenario)}` : ''
  const pageKey = location.pathname.startsWith('/expert/cases/')
    ? 'pages.caseDetail'
    : (pageKeys[location.pathname.split('/')[2] as keyof typeof pageKeys] ??
      'expertWorkspace')
  return (
    <AppHeader
      context={
        <span aria-current="page" className="text-text-strong font-semibold">
          {t(`navigation:${pageKey}`)}
        </span>
      }
      notifications={bell.notifications}
      onMarkNotificationsRead={bell.onMarkRead}
      onMarkAllNotificationsRead={bell.onMarkAllRead}
      onOpenNavigation={openNavigation}
      navigationButtonClassName="min-[960px]:hidden"
      searchLinks={Object.entries(pageKeys).filter(([path]) => path !== 'qualifications').map(([path, key]) => ({
        label: t(`navigation:${key}`),
        to: `/expert/${path}${scenarioSearch}`,
      }))}
      account={{
        name: data?.displayName ?? t('account.fallback'),
        avatarUrl,
        onSignOut: logout,
        links: [
          {
            label: t('navigation:settings'),
            to: `/expert/settings/account${scenarioSearch}`,
            icon: <Settings size={17} />,
            active: location.pathname.startsWith('/expert/settings'),
          },
          {
            // One account, two roles: switch to the customer area without signing out
            label: t('navigation:customerArea'),
            to: DEFAULT_HOME,
            icon: <UserRound size={17} />,
          },
        ],
      }}
    />
  )
}
