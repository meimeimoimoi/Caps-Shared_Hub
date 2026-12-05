import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { PublicFooter } from '@/components/ui/layout/public-footer'
import { useWorkspaceHome } from '@/features/auth/hooks/useWorkspaceHome'
import { PublicNavigation } from '@/components/ui/layout/public-navigation'
import '@/styles/public-site.css'
import '../styles/marketplace.css'

/* Sàn Chuyên gia dùng chung vật liệu của trang chủ (#shub-home: token, nav, footer, nút)
   để hai trang công khai là một sản phẩm; phần riêng của Sàn nằm dưới .mk. */
export function MarketplaceFrame({
  skipTarget,
  children,
}: {
  skipTarget: string
  children: ReactNode
}) {
  const { t } = useTranslation('marketplace')
  const workspace = useWorkspaceHome()
  return (
    <div id="shub-home" className="mk">
      <a className="skip" href={`#${skipTarget}`}>
        {t('skip')}
      </a>
      <div className="env" aria-hidden="true" />
      <PublicNavigation
        appHref={workspace.appHref}
        customerLinks={workspace.customer}
      />
      {workspace.appHref && workspace.customer && (
        <AppBreadcrumb />
      )}
      {children}
      <PublicFooter anchorBase="/" />
    </div>
  )
}

/** Signed-in customers reach the marketplace from their dashboard; show where they are in the app. */
function AppBreadcrumb() {
  const { t } = useTranslation('marketplace')
  const onProfile = useLocation().pathname.startsWith('/experts/')
  const crumb =
    'rounded-sm underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2'
  return (
    <nav aria-label={t('breadcrumb.label')} className="wrap">
      <ol className="text-fg-muted flex flex-wrap items-center gap-1.5 py-3 text-sm">
        <li>
          <Link to="/dashboard" className={crumb}>
            {t('breadcrumb.dashboard')}
          </Link>
        </li>
        <li aria-hidden="true">
          <ChevronRight size={14} />
        </li>
        <li>
          {onProfile ? (
            <Link to="/marketplace" className={crumb}>
              {t('breadcrumb.marketplace')}
            </Link>
          ) : (
            <span aria-current="page" className="text-fg-strong font-medium">
              {t('breadcrumb.marketplace')}
            </span>
          )}
        </li>
        {onProfile && (
          <>
            <li aria-hidden="true">
              <ChevronRight size={14} />
            </li>
            <li aria-current="page" className="text-fg-strong font-medium">
              {t('breadcrumb.profile')}
            </li>
          </>
        )}
      </ol>
    </nav>
  )
}
