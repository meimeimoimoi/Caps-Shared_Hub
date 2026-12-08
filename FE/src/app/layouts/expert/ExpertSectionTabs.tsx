import { NavLink, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useCapabilities, type Capability } from '@/features/expert-context'
import { useExpertDashboard } from '@/features/expert-dashboard/hooks/useExpertDashboard'

type TabKey =
  | 'queue'
  | 'active'
  | 'all'
  | 'services'
  | 'availability'
  | 'bio'
  | 'application'
  | 'qualifications'
type Tab = { to: string; key: TabKey; requires: Capability }

/** Each sidebar entry groups a few pages; the tabs switch between them and keep every old URL working. */
export const EXPERT_SECTIONS: Tab[][] = [
  [
    { to: '/expert/queue', key: 'queue', requires: 'cases.work' },
    { to: '/expert/active', key: 'active', requires: 'cases.work' },
    { to: '/expert/cases', key: 'all', requires: 'cases.work' },
  ],
  [
    { to: '/expert/services', key: 'services', requires: 'services.manage' },
    {
      to: '/expert/availability',
      key: 'availability',
      requires: 'services.manage',
    },
  ],
  [
    { to: '/expert/bio', key: 'bio', requires: 'profile.public' },
  ],
  [
    {
      to: '/expert/application',
      key: 'application',
      requires: 'application.view',
    },
  ],
  [
    {
      to: '/expert/qualifications',
      key: 'qualifications',
      requires: 'application.view',
    },
  ],
]

/** The section whose tab list holds this exact path; detail pages (a case, a pricing form) have none. */
export const sectionOf = (pathname: string) =>
  EXPERT_SECTIONS.find((tabs) => tabs.some((tab) => tab.to === pathname))

export function ExpertSectionTabs() {
  const { t } = useTranslation('navigation')
  const { pathname, search } = useLocation()
  const { has } = useCapabilities()
  const tabs = sectionOf(pathname)?.filter((tab) => has(tab.requires))
  // Same cached query as the sidebar; only new requests get a count, they carry a reply deadline
  const queue = useExpertDashboard().data?.queue
  const waiting =
    queue?.status === 'available'
      ? queue.data.items.filter((i) => i.status === 'PENDING_EXPERT_RESPONSE')
          .length
      : 0
  if (!tabs || tabs.length < 2 || ['/expert/queue', '/expert/active', '/expert/cases', '/expert/services', '/expert/availability'].includes(pathname)) return null
  // Keep only the demo scenario: a status filter belongs to the tab it was set on
  const scenario = new URLSearchParams(search).get('scenario')
  return (
    <nav
      aria-label={t('sectionTabs')}
      className="mb-6 flex gap-1 overflow-x-auto shadow-[inset_0_-1px_0_var(--ep-border)]"
    >
      {tabs.map((tab) => (
        <NavLink
          key={tab.to}
          to={{
            pathname: tab.to,
            search: scenario ? `?scenario=${scenario}` : '',
          }}
          end
          className={({ isActive }) =>
            `flex min-h-11 shrink-0 items-center border-b-2 px-3 text-sm font-medium whitespace-nowrap no-underline transition-colors focus-visible:outline-2 focus-visible:outline-[var(--ep-accent)] ${isActive ? 'border-[var(--ep-accent)] font-semibold text-[var(--ep-ink)]' : 'border-transparent text-[var(--ep-muted)] hover:text-[var(--ep-ink)]'}`
          }
        >
          {t(`tabs.${tab.key}`)}
          {tab.key === 'queue' && waiting > 0 && (
            <span className="ml-2 rounded-full bg-[var(--ep-accent)] px-1.5 text-xs leading-5 font-semibold text-white tabular-nums">
              {waiting}
            </span>
          )}
        </NavLink>
      ))}
    </nav>
  )
}
