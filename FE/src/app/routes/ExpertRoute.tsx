import { useTranslation } from 'react-i18next'
import { useEffect } from 'react'
import { useExpertPresentation } from '@/features/expert-dashboard/hooks/useExpertPresentation'
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth, useAuthStore } from '@/features/auth'
import { useExpertContext } from '@/features/expert-context'
import { ApiError } from '@/lib/api-client'
import { useAuthGate } from './useAuthGate'
import { staffHomePath } from '@/features/auth/utils/permissions'
import '../layouts/expert/expert-theme.css'

export function ExpertRoute() {
  const display = useExpertPresentation()
  const { t } = useTranslation(['expert', 'navigation'])

  const authenticated = useAuthStore((s) => s.isAuthenticated)
  const user = useAuthStore((s) => s.user)
  const gate = useAuthGate()
  const location = useLocation()
  const path = location.pathname
  const title = path.endsWith('/application')
    ? t('tabs.application', { ns: 'navigation' })
    : path.endsWith('/pricing')
      ? t('pricing.title')
      : path.includes('/settings')
        ? t('settings')
        : path.endsWith('/overview')
          ? t('overview')
          : path.endsWith('/queue')
            ? t('workQueue')
            : path.endsWith('/active')
              ? t('activeCasesAlternative')
              : path.endsWith('/services')
                ? t('services')
                : path.endsWith('/availability')
                  ? t('availabilityPage.title')
                  : path.includes('/qualifications')
                    ? t('expertQualifications', { ns: 'navigation' })
                    : path.endsWith('/bio')
                      ? t('publicProfile')
                      : path.endsWith('/income')
                        ? t('income')
                        : path.endsWith('/cases')
                          ? t('clientCases', { ns: 'navigation' })
                          : t('caseDetails')
  useEffect(() => {
    document.title = `${title} | Shared Hub`
  }, [title])
  const context = useExpertContext()
  const { logout } = useAuth()
  // The application and every other portal page need sign-in and a verified email
  if (gate) return gate
  // Staff work only in their own workspace, e.g. after another tab signed in as staff
  const staffHome = user ? staffHomePath(user) : undefined
  if (staffHome) return <Navigate to={staffHome} replace />
  const denied =
    context.error instanceof ApiError && context.error.status === 403
  if (context.isPending)
    return (
      <div className="expert-portal ep-access">
        <div role="status">
          <div className="ep-skeleton ep-skeleton-section" />
          <p>{t('checkingExpertPortalAccess')}</p>
        </div>
      </div>
    )
  if (context.isError || !context.data?.portalAccess.allowed)
    return (
      <div className="expert-portal ep-access">
        <div>
          <h1>
            {denied || context.data?.portalAccess.allowed === false
              ? t('expertPortalAccessUnavailable')
              : t('unableToVerifyAccess')}
          </h1>
          <p>
            {denied
              ? t('theServerHasDeniedAccessToTheExpertPortalForThisAccount')
              : context.isError
                ? t(
                    'yourAccessCouldNotBeCheckedRetryToReconnectYourPermissionsHaveNotBeenDetermined'
                  )
                : context.data?.portalAccess.reason
                  ? display.demoCopy(context.data.portalAccess.reason)
                  : t(
                      'thisAccountIsNotPermittedToEnterTheOperationalExpertPortal'
                    )}
          </p>
          <div className="ep-access-actions">
            <button
              className="ep-button"
              onClick={() => void context.refetch()}
              disabled={context.isFetching}
            >
              {t('retryAccessCheck')}
            </button>
            {authenticated && (
              <button className="ep-button" onClick={logout}>
                {t('signOut')}
              </button>
            )}
            <Link className="ep-link" to="/dashboard">
              {t('backToDashboard')}
            </Link>
          </div>
        </div>
      </div>
    )
  return <Outlet />
}
